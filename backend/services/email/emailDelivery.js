import hostinger from "hostinger-mail-api-sdk";
import nodemailer from "nodemailer";
import { decrypt } from "../../utils/encryption.js";
import { allowedSmtpHosts, emailEncryptionKeyName } from "./emailSettings.js";

const { AccountApi, Configuration, SendApi } = hostinger;

function hostingerConfiguration(accessToken, signal) {
    return new Configuration({
        accessToken,
        baseOptions: { signal, timeout: 8000, maxRedirects: 0, proxy: false, maxContentLength: 64 * 1024 },
    });
}

async function hostingerMailboxes(configuration) {
    const { data } = await new AccountApi(configuration).getCurrentAccount();
    return data.data.mailboxes;
}

export async function listHostingerMailboxes(connection) {
    const credential = decrypt(connection.credential, emailEncryptionKeyName());
    if (!credential) throw new Error("Hostinger credential unavailable");
    return (await hostingerMailboxes(hostingerConfiguration(credential)))
        .map(({ resourceId, address }) => ({ id: resourceId, address }));
}

async function sendViaHostinger(sender, message, accessToken, signal) {
    const configuration = hostingerConfiguration(accessToken, signal);
    const mailboxes = await hostingerMailboxes(configuration);
    const authorized = mailboxes.some(mailbox =>
        mailbox.resourceId === sender.mailboxId && mailbox.address?.toLowerCase() === sender.from.toLowerCase());
    if (!authorized) return { status: "rejected", errorCode: "mailbox_mismatch" };
    await new SendApi(configuration).sendEmail(sender.mailboxId, {
        to: [message.to], subject: message.subject, text: message.text,
        ...(message.html ? { html: message.html } : {}),
        displayName: sender.name,
    });
    return { status: "accepted" };
}

async function sendViaSmtp(connection, sender, message, password, signal) {
    if (!allowedSmtpHosts().includes(connection.host)) return { status: "rejected", errorCode: "host_not_approved" };
    const transport = nodemailer.createTransport({
        host: connection.host, port: connection.port,
        secure: connection.tls === "tls", requireTLS: connection.tls === "starttls",
        tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
        auth: { user: connection.username, pass: password },
        connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
        disableFileAccess: true, disableUrlAccess: true,
    });
    let abort;
    try {
        const sending = transport.sendMail({
            from: { name: sender.name, address: sender.from },
            replyTo: sender.replyTo || undefined,
            to: message.to, subject: message.subject, text: message.text, html: message.html,
        });
        const result = signal ? await Promise.race([sending, new Promise((_, reject) => {
            abort = () => reject(new Error("SMTP acceptance unconfirmed"));
            signal.addEventListener("abort", abort, { once: true });
        })]) : await sending;
        return result.accepted.length ? { status: "accepted" } : { status: "rejected", errorCode: "recipient_rejected" };
    } finally {
        if (abort) signal.removeEventListener("abort", abort);
        transport.close();
    }
}

export async function sendConfiguredEmail(configuration, senderId, message, { timeoutMs } = {}) {
    const sender = configuration.senders.find(entry => entry.id === senderId);
    const connection = configuration.connections.find(entry => entry.id === sender?.connectionId);
    const provider = connection?.type || "unconfigured";
    let secret;
    try { secret = decrypt(connection?.credential, emailEncryptionKeyName()); } catch { /* The dashboard reports the missing credential. */ }
    if (!secret) return { provider, status: "rejected", errorCode: "credential_unavailable" };

    try {
        const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
        const result = provider === "hostinger"
            ? await sendViaHostinger(sender, message, secret, signal)
            : await sendViaSmtp(connection, sender, message, secret, signal);
        return { provider, ...result };
    } catch (error) {
        const status = error.response?.status ?? error.responseCode;
        if ([401, 403, 535].includes(status) || error.code === "EAUTH") {
            return { provider, status: "rejected", errorCode: "authentication_failed" };
        }
        if (status === 429) return { provider, status: "rejected", errorCode: "provider_rate_limit" };
        if ((status >= 400 && status < 500 && provider === "hostinger") || status >= 500 && provider === "smtp") {
            return { provider, status: "rejected", errorCode: "provider_rejected" };
        }
        return { provider, status: "unknown", errorCode: "acceptance_unconfirmed" };
    }
}
