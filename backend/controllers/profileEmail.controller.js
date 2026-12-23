import { getLocalUserModel } from "../config/localDb.js";
import { emailAddress, readEmailSettings } from "../services/email/emailSettings.js";
import { deliverNotification, notificationRule } from "../services/notificationRules.js";
import { generateOTP, hashOTP } from "../utils/otp.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const event = "EMAIL_VERIFICATION";
const proof = (id, email, otp) => hashOTP(`profile-email:${id}:${email}:${otp}`);
const invalidCode = () => new ErrorResponse("Code incorrect, expired, or already used. Request a new code.", 400);

export async function profileEmailStatus(req, res) {
    const user = await getLocalUserModel().findById(req.user._id).select("email +verifiedEmail");
    const { configuration } = await readEmailSettings();
    const sender = notificationRule(configuration, event).steps[0].sender;
    res.set("Cache-Control", "no-store");
    res.json({
        verified: Boolean(user?.email && user.email === user.verifiedEmail),
        available: Boolean(user?.email && !user.email.endsWith("@user.medicare.com") &&
            configuration.senders.some(entry => entry.id === sender && entry.connectionId)),
    });
}

export async function sendProfileEmailCode(req, res) {
    const User = getLocalUserModel();
    const user = await User.findById(req.user._id).select("email sessionVersion +verifiedEmail");
    if (!user || user.email === user.verifiedEmail || user.email.endsWith("@user.medicare.com")) {
        throw new ErrorResponse("A real, unverified account email is required.", 400);
    }
    const email = emailAddress(user.email);
    const { configuration } = await readEmailSettings();
    const step = notificationRule(configuration, event).steps[0];
    if (!configuration.senders.some(entry => entry.id === step.sender && entry.connectionId)) {
        return res.status(503).json({ message: "Email verification is temporarily unavailable." });
    }
    const now = new Date();
    const otp = generateOTP();
    const filter = { _id: user._id, email, verifiedEmail: { $ne: email }, sessionVersion: user.sessionVersion };
    const updated = await User.updateOne({ ...filter,
        $or: [{ "emailVerification.sentAt": { $exists: false } }, { "emailVerification.sentAt": { $lte: new Date(now.getTime() - 60000) } }],
    }, { $set: { emailVerification: {
        email, hash: proof(user._id, email, otp), sentAt: now, expiresAt: new Date(now.getTime() + 600000),
        attempts: 0, sessionVersion: user.sessionVersion,
    } } });
    if (!updated.modifiedCount) {
        res.set("Retry-After", "60");
        throw new ErrorResponse("Wait one minute before requesting another code.", 429);
    }
    const result = await deliverNotification(event, step, { email }, { otp }, configuration, { timeoutMs: 10000 });
    if (["rejected", "skipped"].includes(result.status)) {
        await User.updateOne({ ...filter, "emailVerification.sentAt": now }, { $unset: { "emailVerification.hash": 1 } });
        return res.status(503).json({ message: "The code could not be sent. Try again in one minute." });
    }
    return res.json({ message: result.status === "accepted" ? "Check your email for the code."
        : "Delivery could not be confirmed. Check your email before requesting another code." });
}

export async function verifyProfileEmailCode(req, res) {
    const { otp } = req.body ?? {};
    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) throw invalidCode();
    const User = getLocalUserModel();
    const user = await User.findOneAndUpdate({
        _id: req.user._id, "emailVerification.hash": { $exists: true },
        "emailVerification.expiresAt": { $gt: new Date() }, "emailVerification.attempts": { $lt: 5 },
    }, { $inc: { "emailVerification.attempts": 1 } }, { returnDocument: "after" }).select("+emailVerification");
    if (!user || user.email !== user.emailVerification.email || user.sessionVersion !== user.emailVerification.sessionVersion) throw invalidCode();
    const updated = await User.updateOne({
        _id: user._id, email: user.email, sessionVersion: user.sessionVersion, "emailVerification.sentAt": user.emailVerification.sentAt,
        "emailVerification.expiresAt": { $gt: new Date() }, "emailVerification.hash": proof(user._id, user.email, otp),
    }, { $set: { verifiedEmail: user.email }, $unset: { emailVerification: 1 } });
    if (!updated.modifiedCount) throw invalidCode();
    return res.json({ verified: true });
}
