import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import bcrypt from "bcryptjs";
import { getLocalUserModel } from "../config/localDb.js";
import { disconnectUserSockets } from "../config/socket.js";
import { authLimit } from "../middlewares/securityLimits.js";
import { normalizePhone } from "../services/sms/config.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { generateOTP, hashOTP } from "../utils/otp.js";
import { emailAddress, readEmailSettings } from "../services/email/emailSettings.js";
import { deliverNotification, notificationRule, smsRecoveryEnabled } from "../services/notificationRules.js";

const lifetime = 5 * 60_000;
const cooldown = 60_000;
const event = "PASSWORD_RESET_OTP";

const invalidProof = () => new ErrorResponse("Code expired, incorrect, or already used. Request a new code if needed.", 400);
const validId = (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
const digestGrant = (grant) => createHash("sha256").update(grant).digest("hex");
const sessionVersionFilter = version => version || { $in: [0, null] };
const activeRecovery = (id) => ({
    $or: [{ role: "user" }, { role: "admin", "passwordRecovery.channel": "email" }],
    "passwordRecovery.id": id,
    "passwordRecovery.expiresAt": { $gt: new Date() },
});

function recoveryStillBelongsTo(user) {
    if (!user || (user.sessionVersion || 0) !== user.passwordRecovery.sessionVersion) return false;
    const { channel, destination } = user.passwordRecovery;
    if (channel === "email") return Boolean(destination) && user.email === destination && user.verifiedEmail === destination;
    return channel === "sms" && user.isPhoneVerified && Boolean(user.verifiedRecoveryPhone) &&
        normalizePhone(user.phone) === user.verifiedRecoveryPhone &&
        (!destination || destination === user.verifiedRecoveryPhone);
}

function currentRecoveryAccount(user) {
    const emailRecovery = user.passwordRecovery.channel === "email";
    return {
        _id: user._id, role: user.role, email: user.email, phone: user.phone,
        sessionVersion: sessionVersionFilter(user.passwordRecovery.sessionVersion),
        ...(emailRecovery ? { verifiedEmail: user.verifiedEmail } : {
            isPhoneVerified: true, verifiedRecoveryPhone: user.verifiedRecoveryPhone,
        }),
    };
}

export async function requirePasswordRecovery(req, res, next) {
    res.set("Cache-Control", "no-store");
    const { configuration } = await readEmailSettings();
    const step = notificationRule(configuration, event).steps[0];
    if (step.channel === "sms" && !smsRecoveryEnabled()) {
        return res.status(503).json({ success: false, message: "Password recovery is temporarily unavailable." });
    }
    req.recoveryDelivery = { step, configuration };
    next();
}

const limitRequest = authLimit("password-recovery-send", 4, 60 * 60_000, 25);
export function limitRecoveryRequest(req, res, next) {
    if (req.recoveryDelivery.step.channel === "email") {
        const raw = req.body?.email;
        const email = emailAddress(typeof raw === "string" ? raw.trim().toLowerCase() : raw);
        req.body = { email };
        return limitRequest(req, res, next);
    }
    const phone = req.body?.phone;
    const destination = typeof phone === "string" && phone.length <= 40 && normalizePhone(phone);
    if (!destination) return next(new ErrorResponse("Enter a valid mobile number.", 400));
    req.body = { phone: destination };
    return limitRequest(req, res, next);
}

export async function requestRecovery(req, res) {
    const User = getLocalUserModel();
    const { phone, email } = req.body;
    const { configuration, step } = req.recoveryDelivery;
    const destination = email ?? phone;
    const verifiedContact = step.channel === "email"
        ? { role: { $in: ["user", "admin"] }, email, verifiedEmail: email }
        : { role: "user", isPhoneVerified: true, verifiedRecoveryPhone: phone };
    const id = randomUUID();
    const otp = generateOTP();
    // Allow time for delivery without exposing whether an eligible account was found.
    const responseWindow = delay(5000);
    const matches = await User.find(verifiedContact).select("role phone sessionVersion").limit(2);
    if (matches.length === 1 && (step.channel === "email" || normalizePhone(matches[0].phone) === phone)) {
        const user = matches[0];
        const now = Date.now();
        const claimed = await User.updateOne({
            ...verifiedContact, _id: user._id, role: user.role, phone: user.phone,
            sessionVersion: sessionVersionFilter(user.sessionVersion),
            $or: [
                { "passwordRecovery.issuedAt": { $exists: false } },
                { "passwordRecovery.issuedAt": { $lte: new Date(now - cooldown) } },
            ],
        }, {
            $set: { passwordRecovery: {
                id, channel: step.channel, destination, issuedAt: new Date(now), expiresAt: new Date(now + lifetime),
                attempts: 0, sessionVersion: user.sessionVersion || 0, otpHash: hashOTP(`recovery:${id}:${otp}`),
            } },
        });
        if (claimed.modifiedCount) {
            const outcome = await deliverNotification(event, step, { phone, email }, { otp }, configuration, { timeoutMs: 4000 });
            if (outcome.status === "rejected" || outcome.status === "skipped") {
                await User.updateOne({ _id: user._id, "passwordRecovery.id": id }, { $unset: { "passwordRecovery.otpHash": 1 } });
            }
        }
    }
    await responseWindow;
    return res.status(202).json({
        challengeId: id,
        resendAfter: cooldown / 1000,
        message: "If this contact can be used for recovery, a code will be sent.",
    });
}

export async function verifyRecovery(req, res, next) {
    const { challengeId, otp } = req.body ?? {};
    if (!validId(challengeId) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) return next(invalidProof());
    const User = getLocalUserModel();
    const user = await User.findOneAndUpdate({
        ...activeRecovery(challengeId),
        "passwordRecovery.otpHash": { $exists: true },
        "passwordRecovery.attempts": { $lt: 5 },
    }, { $inc: { "passwordRecovery.attempts": 1 } }, { returnDocument: "after" })
        .select("+passwordRecovery +verifiedRecoveryPhone +verifiedEmail");
    if (!recoveryStillBelongsTo(user)) return next(invalidProof());

    const grant = randomBytes(32).toString("hex");
    const verified = await User.updateOne({
        ...activeRecovery(challengeId),
        ...currentRecoveryAccount(user),
        "passwordRecovery.otpHash": hashOTP(`recovery:${challengeId}:${otp}`),
    }, {
        $set: { "passwordRecovery.grantHash": digestGrant(grant), "passwordRecovery.expiresAt": new Date(Date.now() + lifetime) },
        $unset: { "passwordRecovery.otpHash": 1 },
    });
    if (!verified.modifiedCount) return next(invalidProof());
    return res.json({ resetToken: grant });
}

export async function resetPassword(req, res, next) {
    const { challengeId, resetToken, password } = req.body ?? {};
    if (!validId(challengeId) || typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken)) {
        return next(invalidProof());
    }
    if (typeof password !== "string" || password.trim().length < 8 || Buffer.byteLength(password) > 72) {
        return next(new ErrorResponse("Use at least 8 characters and no more than 72 bytes for your password.", 400));
    }
    const User = getLocalUserModel();
    const filter = { ...activeRecovery(challengeId), "passwordRecovery.grantHash": digestGrant(resetToken) };
    const user = await User.findOne(filter).select("+passwordRecovery +verifiedRecoveryPhone +verifiedEmail");
    if (!recoveryStillBelongsTo(user)) return next(invalidProof());

    // Save the password, revoke sessions and consume the grant in the same write.
    const passwordHash = await bcrypt.hash(password, 10);
    const updated = await User.updateOne({
        ...filter, ...currentRecoveryAccount(user), "passwordRecovery.expiresAt": { $gt: new Date() },
    }, {
        $set: { password: passwordHash },
        $inc: { sessionVersion: 1 },
        $unset: { passwordRecovery: 1 },
    });
    if (!updated.modifiedCount) return next(invalidProof());
    disconnectUserSockets(user._id);
    return res.json({ success: true, phone: user.phone,
        identifier: user.passwordRecovery.channel === "email" ? user.email : user.phone,
        message: "Password updated. Log in with your new password." });
}
