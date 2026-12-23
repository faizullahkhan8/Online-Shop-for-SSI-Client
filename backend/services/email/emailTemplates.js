// Storefront colors and font roles from frontend/src/index.css, inlined for email clients.
const palette = {
    green: "#1e4d28",
    accent: "#4d8d3a",
    paper: "#f9fafb",
    panel: "#ebf7d9",
    ink: "#111827",
    muted: "#6b7280",
    line: "#e5e7eb",
};

const brandLogo = "https://zadapharmacy.com/favicon-butterfly.png";
const bodyFont = "'Plus Jakarta Sans',Arial,Helvetica,sans-serif";
const displayFont = "'Fraunces',Georgia,serif";
const codeFont = "'JetBrains Mono',Consolas,'Courier New',monospace";

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const paragraph = text => `<p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:${palette.ink};overflow-wrap:anywhere;">${escapeHtml(text).replace(/\r\n?|\n/g, "<br>")}</p>`;

function actionLink(url, label) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
        <tr><td bgcolor="${palette.green}" style="border-radius:12px;">
            <a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 20px;color:#ffffff;font-size:16px;line-height:20px;font-weight:bold;text-decoration:none;">${escapeHtml(label)}</a>
        </td></tr>
    </table>`;
}

function detailPanel(label, value, code = false) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
        <tr><td bgcolor="${palette.panel}" style="padding:16px 18px;border:1px solid ${palette.line};border-radius:12px;">
            <p style="margin:0 0 6px;font-size:13px;line-height:18px;color:${palette.green};font-weight:bold;">${escapeHtml(label)}</p>
            <p dir="ltr" style="margin:0;color:${palette.green};overflow-wrap:anywhere;${code
                ? `font-family:${codeFont};font-size:32px;line-height:1.35;letter-spacing:4px;font-weight:bold;`
                : "font-size:17px;line-height:1.5;font-weight:bold;"}">${escapeHtml(value)}</p>
        </td></tr>
    </table>`;
}

function emailLayout({ title, preheader, content }) {
    return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} | Zada Pharmacy</title></head>
<body style="margin:0;padding:0;background-color:${palette.paper};">
    <div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${palette.paper}" style="table-layout:fixed;">
        <tr><td align="center" style="padding:24px 12px;">
            <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="table-layout:fixed;max-width:560px;border:1px solid ${palette.line};border-radius:16px;font-family:${bodyFont};">
                <tr><td style="padding:18px 24px;border-top:4px solid ${palette.accent};border-bottom:1px solid ${palette.line};">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                            <td width="44" valign="middle" style="padding-right:12px;"><img src="${brandLogo}" alt="" width="44" height="44" style="display:block;border:0;width:44px;height:44px;"></td>
                            <td valign="middle" style="color:${palette.green};font-size:20px;line-height:26px;font-weight:bold;">Zada Pharmacy</td>
                        </tr>
                    </table>
                </td></tr>
                <tr><td style="padding:24px 24px 8px;">
                    <h1 style="margin:0 0 14px;color:${palette.green};font-family:${displayFont};font-size:29px;line-height:1.2;overflow-wrap:anywhere;">${escapeHtml(title)}</h1>
                    ${content}
                </td></tr>
                <tr><td bgcolor="${palette.paper}" style="padding:16px 24px;border-top:1px solid ${palette.line};font-size:13px;line-height:20px;color:${palette.muted};">
                    Zada Pharmacy · <a href="https://zadapharmacy.com/" style="color:${palette.green};text-decoration:underline;">zadapharmacy.com</a>
                </td></tr>
            </table>
            <!--[if mso]></td></tr></table><![endif]-->
        </td></tr>
    </table>
</body></html>`;
}

const verificationTitles = {
    REGISTRATION_OTP: "Verify your email address",
    PASSWORD_RESET_OTP: "Reset your password",
    EMAIL_VERIFICATION: "Confirm your account email",
};

export function renderNotificationEmail(event, definition, values, { message, text, origin }) {
    let title = definition.label;
    let preheader = "You have an update from Zada Pharmacy.";
    let content = paragraph(text);

    if (definition.security) {
        title = verificationTitles[event];
        preheader = "Use this one-time code to finish your request.";
        content = paragraph("Enter this code on the Zada Pharmacy screen where you requested it.") +
            detailPanel("Your verification code", values.otp, true) +
            paragraph(`This code expires in ${definition.minutes} minutes. Keep it private. If you didn’t request it, you can ignore this email.`);
        if (message) content += paragraph(message);
    } else if (event.startsWith("ORDER_")) {
        preheader = "Sign in to see the latest information about your order.";
        content = paragraph(message || "Sign in to review your order details and the latest status.") +
            detailPanel("Order reference", values.orderId) +
            actionLink(new URL("/orders", origin), "View your orders");
    } else if (event.startsWith("PRESCRIPTION_")) {
        title = "An update from Zada Pharmacy";
        preheader = "Zada Pharmacy has an update for you.";
        content = paragraph(text) + actionLink(new URL("/contact-us", origin), "Contact the pharmacy");
    } else if (event === "PROMOTION_ANNOUNCEMENT") {
        title = "A new offer for you";
        preheader = "Explore the latest offer from Zada Pharmacy.";
        content = paragraph(message || values.title) + actionLink(new URL("/promotions", origin), "View the offer") +
            `<p style="margin:0 0 20px;font-size:14px;line-height:22px;"><a style="color:${palette.green};text-decoration:underline;" href="${escapeHtml(new URL("/profile#promotion-preferences-heading", origin))}">Manage offer preferences</a></p>`;
    }

    return emailLayout({ title, preheader, content });
}

export function renderEmailSettingsTest(text) {
    return emailLayout({
        title: "Your email sender is working",
        preheader: "This is a test of your Zada Pharmacy email settings.",
        content: paragraph(text),
    });
}
