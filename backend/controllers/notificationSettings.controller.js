import { emailModels, readEmailSettings } from "../services/email/emailSettings.js";
import { notificationEvents, notificationRule, notificationRuleOptions, validateNotificationRule, deliverNotification, smsRecoveryEnabled, buildNotificationEmail } from "../services/notificationRules.js";
import { consumeLimit } from "../middlewares/securityLimits.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const sample = {
    name: "Test customer", otp: "000000", orderId: "TEST-123", status: "sample", amount: 100,
    reply: "Thanks for contacting us.", title: "Sample offer",
};

export async function previewEmailTemplate(req, res) {
    const { event } = req.params;
    if (!Object.hasOwn(notificationEvents, event)) throw new ErrorResponse("Choose a supported notification event.", 400);
    const { revision, configuration } = await readEmailSettings();
    let rule = notificationRule(configuration, event);
    if (req.method === "POST") {
        if (req.body?.revision !== revision) throw new ErrorResponse("Settings changed. Reload before previewing.", 409);
        rule = await validateNotificationRule(event, req.body?.rule, configuration);
    }
    const step = rule.steps.find(entry => entry.channel === "email") ?? { subject: "", message: "" };
    res.set("Cache-Control", "no-store");
    return res.json(buildNotificationEmail(event, step, sample));
}

export async function getNotificationSettings(_req, res) {
    const { revision, configuration } = await readEmailSettings();
    res.set("Cache-Control", "no-store");
    return res.json({
        revision, rules: configuration.notificationRules ?? {}, ...notificationRuleOptions(configuration),
        defaults: Object.fromEntries(Object.keys(notificationEvents).map(event => [event, notificationRule({ ...configuration, notificationRules: {} }, event)])),
        workerEnabled: process.env.NOTIFICATION_WORKER !== "off",
        smsRecoveryEnabled: smsRecoveryEnabled(),
    });
}

export async function getVerificationChannels(_req, res) {
    const { configuration } = await readEmailSettings();
    res.set("Cache-Control", "no-store");
    const recovery = notificationRule(configuration, "PASSWORD_RESET_OTP").steps[0].channel;
    return res.json({
        registration: notificationRule(configuration, "REGISTRATION_OTP").steps[0].channel,
        recovery: recovery === "email" || smsRecoveryEnabled() ? recovery : null,
    });
}

export async function saveNotificationRule(req, res) {
    const { revision, configuration } = await readEmailSettings();
    const conflict = () => new ErrorResponse("Settings changed. Reload before saving this rule.", 409);
    if (req.body?.revision !== revision) throw conflict();
    const event = req.params.event;
    const rule = await validateNotificationRule(event, req.body.rule, configuration);
    const rules = { ...configuration.notificationRules, [event]: rule };
    try {
        const result = await emailModels().Settings.updateOne({ _id: "email", revision }, {
            $set: { configuration: { ...configuration, notificationRules: rules }, revision: revision + 1 },
        }, { upsert: revision === 0 });
        if (!result.modifiedCount && !result.upsertedCount) throw conflict();
    } catch (error) {
        if (error.code === 11000) throw conflict();
        throw error;
    }
    return res.json({ revision: revision + 1, rules });
}

export async function testNotificationRule(req, res) {
    const { revision, configuration } = await readEmailSettings();
    if (req.body?.revision !== revision) throw new ErrorResponse("Settings changed. Reload before testing.", 409);
    const event = req.params.event;
    const rule = await validateNotificationRule(event, req.body.rule, configuration);
    const index = req.body.index;
    const destination = req.body.destination;
    if (!Number.isInteger(index) || !rule.steps[index] || typeof destination !== "string" || destination.length > 254) {
        throw new ErrorResponse("Choose a channel and a valid test recipient.", 400);
    }
    try {
        await consumeLimit("notification-test-user", String(req.user._id), 1, 60_000);
        await consumeLimit("notification-test-global", "all", 15, 3600_000);
    } catch (error) {
        if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
        throw error;
    }
    const step = rule.steps[index];
    const result = await deliverNotification(event, step, { phone: destination, email: destination }, sample, configuration, { test: true });
    return res.json({ result });
}
