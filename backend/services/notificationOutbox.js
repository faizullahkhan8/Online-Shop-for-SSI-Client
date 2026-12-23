import { encrypt, decrypt } from "../utils/encryption.js";
import { businessModels, prepareBusinessRecords } from "./businessRecords.js";
import { sendSMSResult } from "../utils/smsService.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { getLocalPromotionModel, getLocalUserModel } from "../config/localDb.js";
import { readEmailSettings } from "./email/emailSettings.js";
import { deliverNotification } from "./notificationRules.js";
import { normalizePhone } from "./sms/config.js";

export async function enqueueNotification(session, { key, sourceType, sourceId, eventName, ruleEvent = eventName, phone, userId, payload }, options = {}) {
    // Business notifications only. OTPs stay in their existing synchronous verification flow.
    const { configuration } = options.configuration ? options : await readEmailSettings(session);
    const rule = configuration.notificationRules?.[ruleEvent];
    if ((!rule && !phone) || rule?.mode === "off") return;
    const emailStep = rule?.steps.some(step => step.channel === "email");
    const user = options.user ?? (emailStep && userId && await getLocalUserModel().findById(userId)
        .select("email +verifiedEmail").session(session).lean());
    const email = user?.verifiedEmail === user?.email ? user?.email : undefined;
    const record = (recordKey, steps) => ({
        key: recordKey, sourceType, sourceId, eventName: steps ? ruleEvent : eventName,
        channel: steps?.[0].channel, sender: steps?.[0].sender,
        encryptedPayload: encrypt(JSON.stringify({ phone, email, userId, payload, steps })),
    });
    const records = rule?.mode === "both"
        ? rule.steps.map((step, index) => record(index ? key + ":secondary" : key, [step]))
        : [record(key, rule?.steps)];
    await businessModels().Outbox.create(records, { session, ordered: true });
}

export async function processNotificationOutbox({ sender = sendSMSResult, deliver = deliverNotification, limit = 10, now = new Date() } = {}) {
    await prepareBusinessRecords();
    const { Outbox } = businessModels();
    // An expired lease can mean accepted-but-response-lost. Never resend it automatically.
    await Outbox.updateMany({ status: "processing", leaseUntil: { $lte: now } }, { $set: { status: "unknown", errorCode: "worker_lease_expired" } });
    for (let i = 0; i < limit; i++) {
        const event = await Outbox.findOneAndUpdate({ status: "pending" }, { $set: { status: "processing", leaseUntil: new Date(Math.max(now.getTime(), Date.now()) + 120000) }, $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, returnDocument: "after" }).select("+encryptedPayload");
        if (!event) break;
        let result, payload;
        try {
            const raw = decrypt(event.encryptedPayload);
            if (!raw) throw new Error("Unreadable payload");
            payload = JSON.parse(raw);
        } catch { result = { status: "skipped", errorCode: "payload_unavailable" }; }
        const step = payload?.steps?.[event.step];
        if (!result) {
            try {
                if (event.eventName === "PROMOTION_ANNOUNCEMENT") {
                    const today = new Date();
                    const active = await getLocalPromotionModel().exists({ _id: event.sourceId, status: "ACTIVE", startTime: { $lte: today }, endTime: { $gte: today } });
                    const user = await getLocalUserModel().findById(payload.userId)
                        .select("phone email promotionPreferences +verifiedEmail +verifiedRecoveryPhone");
                    const allowed = step?.channel === "email" ? payload.email && payload.email === user?.verifiedEmail && payload.email === user?.email
                        : payload.phone && normalizePhone(payload.phone) === user?.verifiedRecoveryPhone && normalizePhone(user?.phone) === user?.verifiedRecoveryPhone;
                    if (!active) result = { status: "skipped", errorCode: "promotion_inactive" };
                    else if (!allowed || !user?.promotionPreferences?.[step.channel]) result = { status: "skipped", errorCode: "promotion_consent_unavailable" };
                } else if (step?.channel === "email" && payload.email) {
                    const stillVerified = await getLocalUserModel().exists({ _id: payload.userId, email: payload.email, verifiedEmail: payload.email });
                    if (!stillVerified) payload.email = undefined;
                }
                if (!result) {
                    result = step ? await deliver(event.eventName, step, payload, payload.payload)
                        : await sender(event.eventName, payload.phone, payload.payload);
                }
            }
            catch { result = { status: "unknown", errorCode: "unconfirmed_delivery" }; }
        }
        const status = result?.status === "accepted" ? "accepted" : ["rejected", "skipped"].includes(result?.status) ? "blocked" : "unknown";
        const next = step && status === "blocked" && payload.steps[event.step + 1];
        const errorCode = result?.errorCode ?? (status === "unknown" ? "unconfirmed_delivery" : null);
        const attempt = { channel: step?.channel ?? "sms", sender: step?.sender, provider: result?.provider, status, errorCode, at: new Date() };
        await Outbox.updateOne({ _id: event._id, status: "processing", attempts: event.attempts }, {
            $set: next
                ? { status: "pending", step: event.step + 1, channel: next.channel, sender: next.sender, provider: null, errorCode: null }
                : { status, provider: result?.provider ?? null, messageId: result?.messageId ?? null, errorCode },
            $push: { deliveries: { $each: [attempt], $slice: -20 } },
            $unset: { leaseUntil: "" },
        });
    }
}

export async function manageNotification(id, actor, data) {
    const { Outbox } = businessModels();
    if (actor.role !== "admin") throw new ErrorResponse("Not authorized", 403);
    if (typeof data.reason !== "string" || !data.reason.trim() || data.reason.length > 1000) throw new ErrorResponse("A recovery reason is required", 400);
    let filter, status;
    if (data.action === "retry") { filter = { status: "blocked" }; status = "pending"; }
    else if (data.action === "confirm_accepted" || data.action === "confirm_not_sent") {
        if (typeof data.reference !== "string" || !data.reference.trim() || data.reference.length > 200) throw new ErrorResponse("Provider confirmation reference is required", 400);
        filter = { status: "unknown" }; status = data.action === "confirm_accepted" ? "accepted" : "blocked";
    } else throw new ErrorResponse("Invalid recovery action", 400);
    const event = await Outbox.findOneAndUpdate({ _id: id, ...filter }, { $set: { status, errorCode: null }, $push: { history: { actor: actor._id, action: data.action, reason: data.reason.trim(), reference: data.reference?.trim(), at: new Date() } } }, { returnDocument: "after" });
    if (!event) throw new ErrorResponse("Notification state changed or action is unsafe. Refresh first", 409);
    return event;
}

export function startNotificationWorker() {
    if (process.env.NOTIFICATION_WORKER === "off") return () => {};
    let busy = false;
    const timer = setInterval(async () => {
        if (busy) return;
        busy = true;
        try { await processNotificationOutbox(); } catch { console.error("Notification worker needs attention"); }
        finally { busy = false; }
    }, 5000);
    timer.unref();
    return () => clearInterval(timer);
}
