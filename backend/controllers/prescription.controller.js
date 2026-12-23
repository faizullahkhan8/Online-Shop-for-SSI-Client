import { readView, readPage, pagination } from "../utils/readRepresentation.js";
import { prepareBusinessRecords, recordEvent } from "../services/businessRecords.js";
import { enqueueNotification } from "../services/notificationOutbox.js";
import { changePrescription } from "../services/prescriptionLifecycle.js";
import { checkoutPrescriptionStatus, prescriptionSignature, restrictedCheckoutItems } from "../services/checkoutPrescription.js";
import { profileAddresses } from "../utils/profileAddresses.js";
import { safeError } from "../utils/safeLog.js";
import expressAsyncHandler from "express-async-handler";
import { getLocalPrescriptionModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { emitNewPrescription, emitPrescriptionStatusUpdate } from "../config/socket.js";
import { getImageKit } from "../config/imagekit.js";
import { normalizeImage } from "../utils/safeImage.js";
import { findListPage, statusFilter } from "../utils/listPage.js";

export const getUnreadPrescriptionsCount = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));
    const count = await PrescriptionModel.countDocuments({ isArchived: { $ne: true }, isViewed: { $ne: true } });
    res.status(200).json({ success: true, count });
});

export const markPrescriptionViewed = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));

    const prescription = await PrescriptionModel.findOne({ _id: req.params.id, "checkoutItems.0": { $exists: false } });
    if (!prescription) return next(new ErrorResponse("Prescription not found", 404));

    prescription.isViewed = true;
    await prescription.save({ validateModifiedOnly: true });

    try {
        emitPrescriptionStatusUpdate(prescription);
    } catch (socketErr) {
        safeError("[Socket.io] Failed to emit prescription view update:", socketErr);
    }

    res.status(200).json({ success: true, message: "Marked as viewed" });
});

export const validatePrescriptionLocation = (req, res, next) => {
    try {
        const [address] = profileAddresses([{ lat: req.body.address_lat, lng: req.body.address_lng }]);
        if (address.lat === undefined || address.lng === undefined) throw new Error();
        req.body.address_lat = address.lat; req.body.address_lng = address.lng;
        next();
    } catch { next(new ErrorResponse("A valid map location is required", 400)); }
};

export const getCheckoutPrescriptionStatus = expressAsyncHandler(async (req, res) => {
    const items = await restrictedCheckoutItems(req.body.items);
    const userId = req.user.role === "admin" && req.body.userId ? req.body.userId : req.user._id;
    if (!/^[a-f0-9]{24}$/i.test(String(userId))) throw new ErrorResponse("Invalid customer ID", 400);
    const status = await checkoutPrescriptionStatus(userId, items);
    res.set("Cache-Control", "no-store").json({ status, items });
});

export const uploadCheckoutPrescription = expressAsyncHandler(async (req, res) => {
    if (!req.file) throw new ErrorResponse("Prescription image is required", 400);
    let submitted;
    try { submitted = JSON.parse(req.body.items); }
    catch { throw new ErrorResponse("Invalid checkout items", 400); }
    const items = await restrictedCheckoutItems(submitted);
    if (!items.length) throw new ErrorResponse("No selected items require a prescription", 400);
    const Model = getLocalPrescriptionModel();
    const user = req.user;
    await Model.init();
    await prepareBusinessRecords();
    const prescription = new Model({
        userId: user._id, name: user.name, phone: user.phone, checkoutItems: items,
        checkoutSignature: prescriptionSignature(items), checkoutActive: true, privateImage: req.file.buffer,
    });
    try {
        await Model.db.transaction(async session => {
            await prescription.save({ session });
            const key = `prescription:${prescription._id}:created`;
            await recordEvent(session, { key, aggregate: "prescription", recordId: prescription._id, action: "checkout_uploaded", actor: user._id });
            await enqueueNotification(session, { key, sourceType: "prescription", sourceId: prescription._id,
                eventName: "PRESCRIPTION_UPLOADED", phone: user.phone, userId: user._id, payload: { name: user.name, status: "pending" } });
        });
    } catch (error) {
        if (error.code === 11000) throw new ErrorResponse("A prescription already exists for these items. Check its status in checkout.", 409);
        throw error;
    }
    try { emitNewPrescription({ _id: prescription._id, name: user.name }); }
    catch (error) { safeError("Prescription notification failed", error); }
    res.set("Cache-Control", "no-store").status(201).json({ success: true, status: "pending", items });
});

async function readLegacyDocument(path) {
    const parts = typeof path === "string" ? path.replace(/^\//, "").split("/") : [];
    if (!parts.length || parts.some(part => !part || part === "." || part === ".." || /[\\:%?#\x00-\x1f\x7f]/.test(part))) {
        throw new ErrorResponse("Prescription document not found", 404);
    }
    const url = getImageKit().helper.buildSrc({
        src: parts.map(encodeURIComponent).join("/"),
        urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
        expiresIn: 60,
    });
    const limit = 5 * 1024 * 1024;
    let result;
    try {
        result = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
    } catch {
        throw new ErrorResponse("Prescription document is temporarily unavailable", 503);
    }
    if (result.status === 404) throw new ErrorResponse("Prescription document not found", 404);
    const mimetype = result.headers.get("content-type")?.split(";")[0];
    if (!result.ok || !result.body || !["image/jpeg", "image/png", "image/webp"].includes(mimetype)) {
        await result.body?.cancel();
        throw new ErrorResponse("Prescription document is temporarily unavailable", 503);
    }
    const chunks = [];
    let size = 0;
    try {
        for await (const chunk of result.body) {
            size += chunk.length;
            if (size > limit) throw new ErrorResponse("Prescription document exceeds the size limit", 413);
            chunks.push(chunk);
        }
    } catch (error) {
        if (error instanceof ErrorResponse) throw error;
        throw new ErrorResponse("Prescription document is temporarily unavailable", 503);
    }
    return (await normalizeImage({ buffer: Buffer.concat(chunks, size), mimetype })).buffer;
}

const sendPrescriptionImage = checkoutOnly => expressAsyncHandler(async (req, res) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw new ErrorResponse("Prescription not found", 404);
    const Model = getLocalPrescriptionModel();
    const filter = { _id: req.params.id, isArchived: { $ne: true } };
    if (checkoutOnly) filter["checkoutItems.0"] = { $exists: true };
    const prescription = await Model.findOne(filter).select("+privateImage +image");
    if (!prescription) throw new ErrorResponse("Prescription document not found", 404);
    const document = prescription.privateImage || await readLegacyDocument(prescription.image);
    const result = await Model.updateOne(filter, { $set: { isViewed: true } });
    if (!result.matchedCount) throw new ErrorResponse("Prescription document not found", 404);
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" })
        .type("image/webp").send(document);
});
export const getCheckoutPrescriptionImage = sendPrescriptionImage(true);
export const getPrescriptionImage = sendPrescriptionImage(false);

// @desc    Upload a new prescription
// @route   POST /api/prescriptions
// @access  Public (optional customer session)
export const uploadPrescription = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));

    if (!req.file) {
        return next(new ErrorResponse("Prescription image is required", 400));
    }

    const { name, phone, address_text, address_lat, address_lng, notes } = req.body;

    if (typeof name !== "string" || !name.trim() || typeof phone !== "string" || !phone.trim() ||
        address_lat == null || address_lng == null) {
        return next(new ErrorResponse("Name, phone, and map location are required", 400));
    }

    const prescription = new PrescriptionModel({
        userId: req.user?._id || undefined,
        name,
        phone,
        address: {
            text: address_text || "",
            lat: parseFloat(address_lat),
            lng: parseFloat(address_lng),
        },
        ...(req.image ? { image: req.image.filePath, imagekitFileId: req.image.fileId } : { privateImage: req.file.buffer }),
        notes: notes || "",
    });

    await prepareBusinessRecords();
    await PrescriptionModel.db.transaction(async session => {
        await prescription.save({ session });
        await recordEvent(session, { key: `prescription:${prescription._id}:created`, aggregate: "prescription", recordId: prescription._id, action: "uploaded", actor: req.user?._id });
        await enqueueNotification(session, { key: `prescription:${prescription._id}:created`, sourceType: "prescription", sourceId: prescription._id, eventName: "PRESCRIPTION_UPLOADED", phone, userId: prescription.userId, payload: { name: name || "Customer", status: "pending" } });
    });
    try { emitNewPrescription({ _id: prescription._id, name: prescription.name }); }
    catch (error) { safeError("Prescription notification failed", error); }

    res.set("Cache-Control", "no-store").status(201).json({
        success: true,
        prescription,
        message: "Prescription uploaded successfully. We will review it shortly.",
    });
});

// @desc    Get all prescriptions (Admin)
// @route   GET /api/prescriptions
// @access  Private/Admin
const prescriptionSummary = "name status isViewed createdAt updatedAt consumedOrder checkoutItems.product checkoutItems.variantId checkoutItems.name checkoutItems.variantName checkoutItems.quantity";
const prescriptionDetail = "name phone status isViewed createdAt updatedAt consumedOrder checkoutItems image address notes userId";

async function prescriptionPage(Model, filter, req) {
    const page = readPage(req.query);
    const [prescriptions, total] = await Promise.all([
        Model.find(filter).select(prescriptionSummary).sort({ createdAt: -1, _id: -1 })
            .skip(page.skip).limit(page.limit).lean(),
        Model.countDocuments(filter),
    ]);
    return { success: true, prescriptions, pagination: pagination(page, total) };
}

export const getPrescriptionDetail = expressAsyncHandler(async (req, res, next) => {
    const Model = getLocalPrescriptionModel();
    const filter = { _id: req.params.id, isArchived: { $ne: true } };
    if (!["admin", "pharmacist"].includes(req.user.role)) filter.userId = req.user._id;
    const prescription = await Model.findOne(filter).select(prescriptionDetail)
        .populate("userId", "name email phone").lean();
    if (!prescription) return next(new ErrorResponse("Prescription not found", 404));
    res.set("Cache-Control", "private, no-store").json({ success: true, prescription });
});

export const getAllPrescriptions = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));

    if (readView(req.query, ["summary"])) {
        res.set("Cache-Control", "private, no-store");
        return res.json(await prescriptionPage(PrescriptionModel, { isArchived: { $ne: true }, ...statusFilter(req.query.status, ["pending", "processing", "completed", "rejected"]) }, req));
    }
    const filter = { isArchived: { $ne: true }, ...statusFilter(req.query.status, ["pending", "processing", "completed", "rejected"]) };
    const { records, pagination } = await findListPage(PrescriptionModel, filter, req.query);
    const prescriptions = await records.populate("userId", "name email");

    res.set("Cache-Control", "no-store").json({
        success: true,
        prescriptions, pagination,
    });
});

// @desc    Get user prescriptions
// @route   GET /api/prescriptions/my
// @access  Private
export const getUserPrescriptions = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));

    if (readView(req.query, ["summary"])) {
        res.set("Cache-Control", "private, no-store");
        return res.json(await prescriptionPage(PrescriptionModel, { userId: req.user._id, isArchived: { $ne: true } }, req));
    }

    const { records, pagination } = await findListPage(PrescriptionModel, { userId: req.user._id, isArchived: { $ne: true } }, req.query);
    const prescriptions = await records;

    res.set("Cache-Control", "no-store").json({
        success: true,
        prescriptions, pagination,
    });
});

// @desc    Update prescription status (Admin)
// @route   PUT /api/prescriptions/:id/status
// @access  Private/Admin
export const updatePrescriptionStatus = expressAsyncHandler(async (req, res, next) => {
    const { prescription, changed } = await changePrescription(req.params.id, req.user, req.body);
    if (changed) {
        try { emitPrescriptionStatusUpdate(prescription); } catch (error) { safeError("Prescription notification failed", error); }
    }
    res.json({ success: true, prescription, message: "Prescription status updated" });
});

// @desc    Delete prescription (Admin)
// @route   DELETE /api/prescriptions/:id
// @access  Private/Admin
export const deletePrescription = expressAsyncHandler(async (req, res, next) => {
    const PrescriptionModel = getLocalPrescriptionModel();
    if (!PrescriptionModel) return next(new ErrorResponse("Prescription model not found", 500));

    const prescription = await PrescriptionModel.findById(req.params.id);

    if (!prescription) {
        return next(new ErrorResponse("Prescription not found", 404));
    }

    prescription.isArchived = true;
    if (prescription.checkoutItems?.length) prescription.checkoutActive = false;
    await prescription.save();

    res.status(200).json({
        success: true,
        message: "Prescription deleted successfully",
    });
});
