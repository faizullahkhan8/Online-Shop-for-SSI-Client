import { emailAddress, emailModels, readEmailSettings } from "./email/emailSettings.js";
import { sendConfiguredEmail } from "./email/emailDelivery.js";
import { renderNotificationEmail } from "./email/emailTemplates.js";
import { getLocalSettingsModel } from "../config/localDb.js";
import { resolveSmsConfig } from "./sms/config.js";
import { getSmsProviders } from "./sms/registry.js";
import { sendSMSResult, sendTextSMS } from "../utils/smsService.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const order = (label, smsEvent = "ORDER_UPDATE") => ({
    label, smsEvent, variables: ["orderId", "status"],
    subject: "Zada Pharmacy order update",
    message: "Your Zada Pharmacy order {{orderId}} is {{status}}. Sign in to view your order.",
});
const prescription = (label, smsEvent) => ({
    label, smsEvent, variables: ["status"],
    subject: "Zada Pharmacy account update",
    message: "You have a prescription status update. Sign in to Zada Pharmacy to view it.",
});
const otp = (label, smsEvent, minutes) => ({
    label, smsEvent, security: true, minutes, variables: ["otp"],
    subject: "Your Zada Pharmacy verification code",
    message: "Your Zada Pharmacy code is {{otp}}. It expires in " + minutes + " minutes. Do not share it.",
});

export const notificationEvents = {
    REGISTRATION_OTP: otp("Registration verification", "REGISTRATION_OTP", 10),
    PASSWORD_RESET_OTP: otp("Password recovery", "PASSWORD_RESET_OTP", 5),
    EMAIL_VERIFICATION: { ...otp("Profile email verification", undefined, 10), emailOnly: true },
    ORDER_PLACED: order("Order placed", "ORDER_PLACED"),
    ORDER_SHIPPED: order("Order shipped"),
    ORDER_DELIVERED: order("Order delivered"),
    ORDER_CANCELLED: order("Order cancelled"),
    ORDER_ITEM_CANCELLED: { ...order("Order item cancelled"), message: "An item in order {{orderId}} was cancelled. Sign in to view your order." },
    PRESCRIPTION_UPLOADED: prescription("Prescription submitted", "PRESCRIPTION_UPLOADED"),
    PRESCRIPTION_PROCESSING: prescription("Prescription processing", "PRESCRIPTION_UPDATE"),
    PRESCRIPTION_COMPLETED: prescription("Prescription completed", "PRESCRIPTION_UPDATE"),
    PRESCRIPTION_REJECTED: prescription("Prescription rejected", "PRESCRIPTION_UPDATE"),
    PRESCRIPTION_PENDING: prescription("Prescription reopened", "PRESCRIPTION_UPDATE"),
    SUPPORT_REPLY: { label: "Support reply", emailOnly: true, manual: true, variables: ["reply"], subject: "Reply from Zada Pharmacy support", message: "{{reply}}" },
    PROMOTION_ANNOUNCEMENT: { label: "Promotion announcement", manual: true, variables: ["title"], subject: "An offer from Zada Pharmacy", message: "New offer at Zada Pharmacy: {{title}}." },
};

export function notificationRule(configuration, event) {
    return configuration.notificationRules?.[event] ?? (notificationEvents[event]?.manual ? { mode: "off", steps: [] } : {
        mode: "single", steps: [{
            channel: notificationEvents[event]?.emailOnly ? "email" : "sms",
            sender: notificationEvents[event]?.emailOnly ? configuration.routes?.security ?? "" : "",
            subject: "", message: "",
        }],
    });
}

export function smsRecoveryEnabled() {
    return process.env.PASSWORD_RECOVERY_SMS !== "off" &&
        (process.env.NODE_ENV !== "production" || process.env.PASSWORD_RECOVERY_SMS === "on");
}

export function notificationRuleOptions(configuration) {
    return {
        events: notificationEvents,
        senders: configuration.senders.filter(sender => sender.connectionId).map(({ id, from, name }) => ({ id, from, name })),
        smsProviders: getSmsProviders().map(({ id, label }) => ({ id, label })),
    };
}

export async function validateNotificationRule(event, input, configuration) {
    const definition = Object.hasOwn(notificationEvents, event) && notificationEvents[event];
    const invalid = message => new ErrorResponse(message, 400);
    if (!definition) throw invalid("Choose a supported notification event.");
    const { mode, steps } = input ?? {};
    const count = { off: 0, single: 1, both: 2, fallback: 2 }[mode];
    if (!Number.isInteger(count) || !Array.isArray(steps) || steps.length !== count ||
        (definition.security && mode !== "single") || (definition.emailOnly && count > 1) ||
        new Set(steps.map(step => step?.channel)).size !== count) {
        throw invalid("Choose a valid channel arrangement for this event.");
    }
    const normalized = [];
    for (const step of steps) {
        if (!["email", "sms"].includes(step?.channel) || (definition.emailOnly && step.channel !== "email")) {
            throw invalid(definition.emailOnly ? "Choose Email for this event." : "Choose Email or SMS.");
        }
        const { channel } = step;
        const sender = step.sender ?? "";
        if (typeof sender !== "string") throw invalid("Choose a saved sender or provider.");
        if (channel === "email" && !configuration.senders.some(entry => entry.id === sender && entry.connectionId)) {
            throw invalid("Choose a connected email sender.");
        }
        if (channel === "sms" && sender) {
            resolveSmsConfig(await getLocalSettingsModel().findOne(), { smsProvider: sender });
        }
        const message = step.message ?? "";
        const subject = channel === "email" ? step.subject ?? "" : "";
        if (typeof message !== "string" || message.length > (channel === "sms" ? 480 : 4000) ||
            typeof subject !== "string" || subject.length > 150 || /[\r\n\x00-\x1f]/.test(subject)) {
            throw invalid("Check the template length and email subject.");
        }
        const tokens = value => Array.from(value.matchAll(/\{\{([^{}]*)\}\}/g), match => match[1]);
        const variables = tokens(message);
        if (variables.some(token => !definition.variables.includes(token)) || tokens(subject).length ||
            /\{\{|\}\}/.test(message.replace(/\{\{[^{}]*\}\}/g, ""))) {
            throw invalid("Use only the listed placeholders in the message. Keep the email subject as plain text.");
        }
        if (definition.security && message.trim() && variables.filter(token => token === "otp").length !== 1) {
            throw invalid("Include {{otp}} once in the verification message.");
        }
        if (event === "SUPPORT_REPLY" && message.trim() && !variables.includes("reply")) {
            throw invalid("Include {{reply}} in the support message.");
        }
        normalized.push({ channel, sender, subject: subject.trim(), message: message.trim() });
    }
    return { mode, steps: normalized };
}

function notificationContent(event, step, values) {
    const definition = notificationEvents[event];
    const render = template => template.replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key] ?? ""));
    const origin = process.env.FRONTEND_URL || "https://zadapharmacy.com";
    const message = step.message ? render(step.message) : undefined;
    let text = message ?? render(definition.message);
    if (event === "PROMOTION_ANNOUNCEMENT") {
        text += `\nView offer: ${new URL("/promotions", origin)}\nManage offers: ${new URL("/profile#promotion-preferences-heading", origin)}`;
    }
    return { definition, origin, message, text };
}

export function buildNotificationEmail(event, step, values) {
    const { definition, origin, message, text } = notificationContent(event, step, values);
    const body = !message && event.startsWith("PRESCRIPTION_")
        ? "There is an update for you. Contact Zada Pharmacy if you need help."
        : text;
    return {
        subject: step.subject || definition.subject,
        text: body,
        html: renderNotificationEmail(event, definition, values, { message, text: body, origin }),
    };
}

export async function deliverNotification(event, step, contacts, values, configuration, options = {}) {
    if (step.channel === "sms") {
        const { definition, message, text } = notificationContent(event, step, values);
        const smsOptions = { ...options, draft: step.sender ? { smsProvider: step.sender } : {} };
        return message || event === "PROMOTION_ANNOUNCEMENT"
            ? sendTextSMS(contacts.phone, text, { ...smsOptions, eventName: event })
            : sendSMSResult(definition.smsEvent, contacts.phone, values, smsOptions);
    }
    try { emailAddress(contacts.email); }
    catch { return { status: "skipped", errorCode: "email_unavailable" }; }
    const config = configuration ?? (await readEmailSettings()).configuration;
    const result = await sendConfiguredEmail(config, step.sender, {
        to: contacts.email,
        ...buildNotificationEmail(event, step, values),
    }, options);
    if (notificationEvents[event].security || options.test) {
        try {
            await emailModels().Attempt.create({ eventName: event, senderId: step.sender, ...result });
        } catch {
            console.error("Notification email attempt metadata could not be stored.");
        }
    }
    return result;
}
