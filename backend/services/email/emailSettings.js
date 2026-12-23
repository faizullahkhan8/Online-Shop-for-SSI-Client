import { Schema } from "mongoose";
import { getLocalUserModel } from "../../config/localDb.js";
import { ErrorResponse } from "../../utils/ErrorResponse.js";
import { encrypt } from "../../utils/encryption.js";

export function emailEncryptionKeyName() {
    return process.env.EMAIL_ENCRYPTION_KEY ? "EMAIL_ENCRYPTION_KEY" : "ENCRYPTION_KEY";
}

const settingsSchema = new Schema({
    _id: String,
    revision: Number,
    configuration: { type: Schema.Types.Mixed, select: false },
});

const attemptSchema = new Schema({
    senderId: String,
    eventName: String,
    provider: String,
    status: String,
    errorCode: String,
    createdAt: { type: Date, default: Date.now, expires: 30 * 86400 },
});

export const emailTypes = ["security", "orders", "support", "promotions"];
const defaults = {
    connections: [],
    senders: [
        { id: "security", name: "Zada Pharmacy", from: "no-reply@zadapharmacy.com", replyTo: "", connectionId: "", mailboxId: "" },
        { id: "orders", name: "Zada Pharmacy Orders", from: "orders@zadapharmacy.com", replyTo: "", connectionId: "", mailboxId: "" },
        { id: "support", name: "Zada Pharmacy Support", from: "contact@zadapharmacy.com", replyTo: "", connectionId: "", mailboxId: "" },
    ],
    routes: { security: "security", orders: "orders", support: "support", promotions: "" },
};

export function emailModels() {
    const db = getLocalUserModel().db;
    return {
        Settings: db.models.EmailSettings || db.model("EmailSettings", settingsSchema),
        Attempt: db.models.EmailAttempt || db.model("EmailAttempt", attemptSchema),
    };
}

export async function readEmailSettings(session) {
    const query = emailModels().Settings.findById("email").select("+configuration").lean();
    if (session) query.session(session);
    const stored = await query;
    return stored || { revision: 0, configuration: defaults };
}

export function publicEmailSettings({ revision, configuration }) {
    return {
        revision,
        senders: configuration.senders,
        routes: configuration.routes,
        connections: configuration.connections.map(({ credential, ...connection }) => ({
            ...connection, credentialConfigured: Boolean(credential),
        })),
        smtpHosts: allowedSmtpHosts(),
    };
}

const invalid = (message) => new ErrorResponse(message, 400);
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const addressPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function emailAddress(value) {
    if (typeof value !== "string" || value.length > 254 || !addressPattern.test(value)) {
        throw invalid("Enter a single valid email address.");
    }
    return value;
}

export function allowedSmtpHosts() {
    return [...new Set(["smtp.hostinger.com", ...(process.env.EMAIL_SMTP_HOSTS || "").split(",").map(host => host.trim().toLowerCase()).filter(Boolean)])];
}

function field(value, label, max = 100) {
    if (typeof value !== "string" || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
        throw invalid(`Enter a valid ${label}.`);
    }
    return value.trim();
}

function list(value, label) {
    if (!Array.isArray(value) || value.length > 50) throw invalid(`Use up to 50 ${label}.`);
    const ids = new Set();
    for (const item of value) {
        if (!item || typeof item.id !== "string" || !idPattern.test(item.id) || ids.has(item.id)) {
            throw invalid(`Each entry in ${label} must have a unique ID.`);
        }
        ids.add(item.id);
    }
    return value;
}

function connectionConfig(item, previous) {
    const connection = { id: item.id, name: field(item.name, "connection name"), type: item.type };
    if (item.type === "smtp") {
        const host = field(item.host, "SMTP host").toLowerCase();
        if (!allowedSmtpHosts().includes(host)) throw invalid("Choose an approved SMTP host.");
        const port = Number(item.port);
        if (!["tls", "starttls"].includes(item.tls) || !(item.tls === "tls" ? port === 465 : [587, 2525].includes(port))) {
            throw invalid("Use port 465 for TLS, or 587/2525 for STARTTLS.");
        }
        Object.assign(connection, { host, port, tls: item.tls, username: field(item.username, "SMTP username", 254) });
    } else if (item.type !== "hostinger") {
        throw invalid("Choose a supported email provider.");
    }
    const canKeep = previous?.type === item.type &&
        (item.type !== "smtp" || (previous.host === connection.host && previous.username === connection.username));
    if (item.secret !== undefined && (typeof item.secret !== "string" || item.secret.length > 2048 || /[\x00-\x1f\x7f]/.test(item.secret))) {
        throw invalid("Enter a valid connection credential.");
    }
    if (item.type === "hostinger" && item.secret && /\s/.test(item.secret)) throw invalid("Enter a valid Hostinger API token.");
    const credential = item.secret ? encrypt(item.secret, emailEncryptionKeyName()) : canKeep ? previous.credential : undefined;
    if (!credential) throw invalid(`Enter the credential for ${connection.name}.`);
    return { ...connection, credential };
}

export function validateEmailSettings(body, previous) {
    const connections = list(body.connections, "connections").map(item =>
        connectionConfig(item, previous.connections.find(connection => connection.id === item.id)));
    const senders = list(body.senders, "senders").map(item => {
        const connectionId = item.connectionId || "";
        const connection = connections.find(entry => entry.id === connectionId);
        if (connectionId && !connection) throw invalid("Choose an existing connection for each sender.");
        const from = emailAddress(item.from);
        const replyTo = item.replyTo ? emailAddress(item.replyTo) : "";
        const mailboxId = connection?.type === "hostinger" ? item.mailboxId : "";
        if (connection?.type === "hostinger" && (typeof mailboxId !== "string" || !idPattern.test(mailboxId))) {
            throw invalid("Enter the Hostinger sender mailbox ID.");
        }
        if (connection?.type === "hostinger" && replyTo && replyTo.toLowerCase() !== from.toLowerCase()) {
            throw invalid("Custom Reply-To requires an SMTP connection.");
        }
        return { id: item.id, name: field(item.name, "sender display name"), from, replyTo, connectionId, mailboxId };
    });
    if (!body.routes || typeof body.routes !== "object" || Array.isArray(body.routes)) throw invalid("Set the sender routes.");
    const routes = Object.fromEntries(emailTypes.map(type => {
        const sender = body.routes[type] ?? "";
        if (sender !== "" && !senders.some(entry => entry.id === sender)) throw invalid("Choose an existing sender for each route.");
        return [type, sender];
    }));
    for (const rule of Object.values(previous.notificationRules ?? {})) {
        if (rule.steps.some(step => step.channel === "email" && !senders.some(sender => sender.id === step.sender && sender.connectionId))) {
            throw invalid("Change the notification rule before disconnecting its email sender.");
        }
    }
    return { ...previous, connections, senders, routes };
}
