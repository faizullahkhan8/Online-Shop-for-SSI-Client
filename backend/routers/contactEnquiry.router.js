import { Router } from "express";
import { getLocalContactEnquiryModel } from "../config/localDb.js";
import { authorize, isAuth } from "../middlewares/auth.middleware.js";
import { consumeLimit } from "../middlewares/securityLimits.js";
import { contactStatuses } from "../models/contactEnquiry.model.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { supportRoles } from "../utils/staffRoles.js";

const router = Router();
const support = [isAuth, authorize(supportRoles)];
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fields = [
    ["name", "Name", 2, 100],
    ["email", "Email", 3, 254],
    ["subject", "Subject", 3, 140],
    ["message", "Message", 10, 3000],
];

router.post("/", async (req, res) => {
    const id = req.get("Idempotency-Key");
    if (!uuidPattern.test(id || "")) throw new ErrorResponse("Invalid enquiry request.", 400);

    const entry = {};
    for (const [key, label, min, max] of fields) {
        const raw = req.body?.[key];
        const value = typeof raw === "string" ? raw.trim() : "";
        const invalidControl = key === "message" ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
        if (value.length < min || value.length > max || invalidControl.test(value)) {
            throw new ErrorResponse(`${label} must contain ${min} to ${max} characters of plain text.`, 400);
        }
        entry[key] = value;
    }
    if (!emailPattern.test(entry.email)) throw new ErrorResponse("Enter a valid email address.", 400);

    const Enquiry = getLocalContactEnquiryModel();
    const confirmRetry = (existing) => {
        if (!existing || fields.some(([key]) => existing[key] !== entry[key])) {
            throw new ErrorResponse("This enquiry request was already used.", 409);
        }
        return res.json({ success: true });
    };

    const existing = await Enquiry.findById(id).lean();
    if (existing) return confirmRetry(existing);

    try {
        await consumeLimit("contact-enquiry:ip", req.ip, 15, 60 * 60_000);
        await Enquiry.create({ _id: id, ...entry });
    } catch (error) {
        if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
        if (error.code !== 11000) throw error;
        return confirmRetry(await Enquiry.findById(id).lean());
    }
    return res.status(201).json({ success: true });
});

router.get("/", ...support, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { status, page = "1" } = req.query;
    if ((status !== undefined && !contactStatuses.includes(status)) ||
        typeof page !== "string" || !/^[1-9]\d{0,4}$/.test(page)) {
        throw new ErrorResponse("Invalid enquiry filters.", 400);
    }

    const filter = status ? { status } : {};
    const Enquiry = getLocalContactEnquiryModel();
    const pageSize = 20;
    const [entries, total] = await Promise.all([
        Enquiry.find(filter).sort({ createdAt: -1, _id: -1 })
            .skip((Number(page) - 1) * pageSize).limit(pageSize).lean(),
        Enquiry.countDocuments(filter),
    ]);
    res.json({ entries, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
});

router.patch("/:id", ...support, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { id } = req.params;
    const { status, expectedStatus } = req.body || {};
    if (!uuidPattern.test(id) || !contactStatuses.includes(status) || !contactStatuses.includes(expectedStatus)) {
        throw new ErrorResponse("Invalid enquiry status.", 400);
    }

    const Enquiry = getLocalContactEnquiryModel();
    const updated = await Enquiry.findOneAndUpdate(
        { _id: id, status: expectedStatus },
        { $set: { status } },
        { returnDocument: "after" },
    ).lean();
    if (updated) return res.json(updated);
    const latest = await Enquiry.findById(id).lean();
    if (!latest) throw new ErrorResponse("This enquiry could not be found.", 404);
    if (latest.status === status) return res.json(latest);
    throw new ErrorResponse("Another admin updated this enquiry. Review the latest status and try again.", 409);
});

export default router;
