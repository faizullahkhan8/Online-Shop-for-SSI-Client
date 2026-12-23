import { getLocalPromotionModel, getLocalUserModel } from "../config/localDb.js";
import { emailAddress, readEmailSettings } from "../services/email/emailSettings.js";
import { enqueueNotification } from "../services/notificationOutbox.js";
import { notificationRule } from "../services/notificationRules.js";
import { prepareBusinessRecords } from "../services/businessRecords.js";
import { normalizePhone } from "../services/sms/config.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const promotionEvent = "PROMOTION_ANNOUNCEMENT";
const supportEvent = "SUPPORT_REPLY";
const objectId = /^[a-f0-9]{24}$/i;
const promotionFields = "+notificationCursor +notificationRevision +notificationsQueued";

export async function promotionPreferences(req, res) {
    const user = await getLocalUserModel().findById(req.user._id)
        .select("email phone isPhoneVerified promotionPreferences +verifiedEmail +verifiedRecoveryPhone");
    if (!user) throw new ErrorResponse("Account not found.", 404);
    const available = {
        email: Boolean(user.verifiedEmail && user.verifiedEmail === user.email),
        sms: Boolean(user.isPhoneVerified && user.verifiedRecoveryPhone && user.verifiedRecoveryPhone === normalizePhone(user.phone)),
    };
    const preferences = { email: Boolean(user.promotionPreferences?.email), sms: Boolean(user.promotionPreferences?.sms) };
    if (req.method === "PUT") {
        const { email, sms } = req.body ?? {};
        if (typeof email !== "boolean" || typeof sms !== "boolean" || (email && !available.email) || (sms && !available.sms)) {
            throw new ErrorResponse("Verify the contact before opting in to offers.", 400);
        }
        const result = await getLocalUserModel().updateOne({
            _id: user._id, email: user.email, phone: user.phone,
            ...(email ? { verifiedEmail: user.email } : {}),
            ...(sms ? { verifiedRecoveryPhone: user.verifiedRecoveryPhone } : {}),
        }, { $set: { promotionPreferences: { email, sms } } });
        if (!result.matchedCount) throw new ErrorResponse("Account details changed. Reload your preferences.", 409);
        Object.assign(preferences, { email, sms });
    }
    res.set("Cache-Control", "no-store");
    return res.json({ preferences, available });
}

export async function queueSupportReply(req, res) {
    if (process.env.NOTIFICATION_WORKER === "off") return res.status(503).json({ message: "The delivery worker is disabled." });
    const { email, reply, requestId, revision } = req.body ?? {};
    const address = emailAddress(typeof email === "string" ? email.trim().toLowerCase() : email);
    if (typeof reply !== "string" || !reply.trim() || reply.length > 2000 ||
        typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId)) {
        throw new ErrorResponse("Enter a reply of up to 2,000 characters.", 400);
    }
    const User = getLocalUserModel();
    await prepareBusinessRecords();
    await User.db.transaction(async session => {
        const settings = await readEmailSettings(session);
        if (settings.revision !== revision) throw new ErrorResponse("Notification settings changed. Reload before queueing.", 409);
        if (notificationRule(settings.configuration, supportEvent).mode === "off") {
            throw new ErrorResponse("Save an active support reply rule first.", 409);
        }
        const user = await User.findOne({ email: address, verifiedEmail: address, role: "user" })
            .select("email +verifiedEmail").session(session).lean();
        if (!user) throw new ErrorResponse("Choose a customer account with a verified email.", 400);
        await enqueueNotification(session, {
            key: `support:${req.user._id}:${requestId}`, sourceType: "support", sourceId: user._id,
            userId: user._id, eventName: supportEvent, payload: { reply: reply.trim() },
        }, { configuration: settings.configuration, user });
    });
    return res.status(202).json({ message: "Support reply queued." });
}

export async function promotionQueueStatus(req, res) {
    const promotion = await getLocalPromotionModel().findById(req.params.id).select(promotionFields);
    if (!promotion) throw new ErrorResponse("Promotion not found.", 404);
    return res.json({ revision: promotion.notificationRevision ?? 0, complete: Boolean(promotion.notificationsQueued) });
}

export async function queuePromotionBatch(req, res) {
    if (process.env.NOTIFICATION_WORKER === "off") return res.status(503).json({ message: "The delivery worker is disabled." });
    if (!objectId.test(req.params.id)) throw new ErrorResponse("Invalid promotion.", 400);
    const { revision, settingsRevision } = req.body ?? {};
    const Promotion = getLocalPromotionModel();
    await prepareBusinessRecords();
    const outcome = await Promotion.db.transaction(async session => {
        const now = new Date();
        const promotion = await Promotion.findOne({
            _id: req.params.id, status: "ACTIVE", startTime: { $lte: now }, endTime: { $gte: now },
        }).select(promotionFields).session(session);
        if (!promotion) throw new ErrorResponse("Choose an active promotion.", 409);
        const currentRevision = promotion.notificationRevision ?? 0;
        if (revision !== currentRevision || promotion.notificationsQueued) throw new ErrorResponse("The audience has changed or is already queued. Reload the campaign.", 409);
        const settings = await readEmailSettings(session);
        if (settings.revision !== settingsRevision) throw new ErrorResponse("Notification settings changed. Reload before queueing.", 409);
        const rule = notificationRule(settings.configuration, promotionEvent);
        if (rule.mode === "off") throw new ErrorResponse("Save an active promotion announcement rule first.", 409);
        const audience = rule.steps.map(step => step.channel === "email"
            ? { "promotionPreferences.email": true, verifiedEmail: { $type: "string" }, $expr: { $eq: ["$email", "$verifiedEmail"] } }
            : { "promotionPreferences.sms": true, isPhoneVerified: true, verifiedRecoveryPhone: { $type: "string" } });
        const users = await getLocalUserModel().find({
            role: "user", $or: audience, ...(promotion.notificationCursor ? { _id: { $gt: promotion.notificationCursor } } : {}),
        }).select("email phone +verifiedEmail +verifiedRecoveryPhone").sort({ _id: 1 }).limit(51).session(session).lean();
        const batch = users.slice(0, 50);
        promotion.notificationCursor = batch.at(-1)?._id ?? promotion.notificationCursor;
        promotion.notificationRevision = currentRevision + 1;
        promotion.notificationsQueued = users.length <= 50;
        await promotion.save({ session });
        for (const user of batch) {
            await enqueueNotification(session, {
                key: `promotion:${promotion._id}:${user._id}`, sourceType: "promotion", sourceId: promotion._id,
                userId: user._id, phone: user.verifiedRecoveryPhone, eventName: promotionEvent, payload: { title: promotion.title.slice(0, 140) },
            }, { configuration: settings.configuration, user });
        }
        return { revision: promotion.notificationRevision, complete: promotion.notificationsQueued, queued: batch.length };
    });
    return res.status(202).json(outcome);
}
