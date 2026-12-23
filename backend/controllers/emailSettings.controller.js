import { emailAddress, emailEncryptionKeyName, emailModels, publicEmailSettings, readEmailSettings, validateEmailSettings } from "../services/email/emailSettings.js";
import { listHostingerMailboxes, sendConfiguredEmail } from "../services/email/emailDelivery.js";
import { renderEmailSettingsTest } from "../services/email/emailTemplates.js";
import { consumeLimit } from "../middlewares/securityLimits.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

export async function getEmailSettings(_req, res) {
    res.set("Cache-Control", "no-store");
    const stored = await readEmailSettings();
    const attempts = await emailModels().Attempt.find().sort({ createdAt: -1 }).limit(12).lean();
    return res.json({ ...publicEmailSettings(stored), attempts });
}

export async function saveEmailSettings(req, res, next) {
    const body = req.body ?? {};
    const stored = await readEmailSettings();
    const conflict = () => new ErrorResponse("Email settings changed in another session. Reload before saving.", 409);
    if (body.revision !== stored.revision) return next(conflict());
    let configuration;
    try {
        configuration = validateEmailSettings(body, stored.configuration);
    } catch (error) {
        if (error instanceof ErrorResponse && error.statusCode === 503) {
            return res.status(503).json({ success: false, message: `Email credentials could not be saved. Configure a valid 32-byte ${emailEncryptionKeyName()} on the backend and restart it.` });
        }
        throw error;
    }
    const { Settings } = emailModels();
    const revision = stored.revision + 1;
    try {
        const saved = await Settings.updateOne({ _id: "email", revision: stored.revision }, {
            $set: { configuration, revision },
        }, { upsert: stored.revision === 0 });
        if (!saved.modifiedCount && !saved.upsertedCount) return next(conflict());
    } catch (error) {
        if (error.code === 11000) return next(conflict());
        throw error;
    }
    return res.json(publicEmailSettings({ revision, configuration }));
}

export async function getEmailMailboxes(req, res, next) {
    res.set("Cache-Control", "no-store");
    const { configuration } = await readEmailSettings();
    const connection = configuration.connections.find(entry => entry.id === req.params.id && entry.type === "hostinger");
    if (!connection) return next(new ErrorResponse("Save a Hostinger Mail API connection first.", 404));
    await consumeLimit("email-mailbox-list", String(req.user._id), 10, 60_000);
    try {
        return res.json({ mailboxes: await listHostingerMailboxes(connection) });
    } catch {
        return res.status(502).json({ message: "Could not load Hostinger mailboxes. Check the saved token and its mailbox permissions." });
    }
}

export async function testEmailSettings(req, res, next) {
    const { senderId, to, revision } = req.body ?? {};
    const recipient = emailAddress(to);
    const stored = await readEmailSettings();
    if (revision !== stored.revision) return next(new ErrorResponse("Reload the saved email settings before testing.", 409));
    const sender = stored.configuration.senders.find(entry => entry.id === senderId);
    if (!sender?.connectionId) return next(new ErrorResponse("Save a connection for this sender before testing.", 400));
    try {
        await consumeLimit("email-test-account", String(req.user._id), 1, 60_000);
        await consumeLimit("email-test-global", "all", 15, 60 * 60_000);
    } catch (error) {
        if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
        throw error;
    }
    const text = "This is a test from Zada Pharmacy. If you received it, this sender reached your inbox.";
    const result = await sendConfiguredEmail(stored.configuration, sender.id, {
        to: recipient,
        subject: "Zada Pharmacy email settings test",
        text,
        html: renderEmailSettingsTest(text),
    });
    try {
        await emailModels().Attempt.create({ senderId: sender.id, ...result });
    } catch {
        // Preserve the provider outcome so an audit failure does not encourage a repeat send.
        console.error("Email test metadata could not be saved.");
    }
    return res.json({ result });
}
