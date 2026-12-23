import { imageFolders } from "../config/imageFolders.js";
import { createHash, randomUUID } from "node:crypto";
import { Schema } from "mongoose";
import { getLocalProductModel, getLocalCategoryModel, getLocalVendorModel } from "../config/localDb.js";
import imagekit from "../config/imagekit.js";
import { prepareBusinessRecords, recordEvent } from "./businessRecords.js";
import { catalogError, claimCatalogSkus, normalizeSku } from "./catalogSku.js";
import { safeError } from "../utils/safeLog.js";
import { safeHtml } from "../utils/safeHtml.js";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const objectId = /^[a-f\d]{24}$/i;
const draftSchema = new Schema({ _id: String, owner: { type: Schema.Types.ObjectId, required: true },
    revision: { type: Number, default: 1 }, data: Schema.Types.Mixed, productId: Schema.Types.ObjectId }, { timestamps: true });
draftSchema.index({ owner: 1, updatedAt: -1 });
const uploadSchema = new Schema({ _id: String, draftId: { type: String, index: true }, assetId: String, hash: String,
    status: String, lease: String, expiresAt: Date, image: { url: String, filePath: String, fileId: String } });

function models() {
    const Product = getLocalProductModel();
    const { db } = Product;
    return { Product, Draft: db.models.ProductDraft ?? db.model("ProductDraft", draftSchema),
        Upload: db.models.ProductDraftUpload ?? db.model("ProductDraftUpload", uploadSchema) };
}

function invalid(field, message, status = 400) { throw catalogError(message, status, field); }
function text(value, max, field) {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string" || value.length > max) invalid(field, `Enter text of up to ${max} characters.`);
    return value;
}
function array(value, max, field) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > max) invalid(field, `Choose no more than ${max} entries.`);
    return value;
}
const priceText = (value, field) => text(typeof value === "number" ? String(value) : value, 24, field);
const imageIds = (value, field) => array(value, 5, field).map(id => {
    if (typeof id !== "string" || !uuid.test(id)) invalid(field, "Invalid draft image.");
    return id;
});

function normalizeDraft(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) || !["simple", "variants"].includes(input.mode)) invalid("mode", "Choose a product type.");
    return {
        mode: input.mode, name: text(input.name, 160, "name"), category: text(input.category, 24, "category"),
        vendor: text(input.vendor, 24, "vendor"), description: text(input.description, 12000, "description"),
        slug: text(input.slug, 160, "slug").trim(), productType: text(input.productType, 120, "productType").trim(),
        badges: array(input.badges, 20, "badges").map(badge => text(badge, 80, "badges")),
        details: array(input.details, 24, "details").map((detail, index) => ({
            title: text(detail?.title, 160, `details.${index}`),
            contentHTML: safeHtml(text(detail?.contentHTML, 128000, `details.${index}`)),
            contentJSON: text(detail?.contentJSON, 128000, `details.${index}`),
        })),
        requiresPrescription: typeof input.requiresPrescription === "boolean" ? input.requiresPrescription : null,
        sku: text(input.sku, 64, "sku"), price: priceText(input.price, "price"),
        optionInputs: input.optionInputs == null ? null : array(input.optionInputs, 3, "options").map(option => ({
            name: text(option?.name, 40, "options"), values: text(option?.values, 600, "options"),
        })),
        options: array(input.options, 3, "options").map(option => ({ name: text(option?.name, 40, "options"),
            values: array(option?.values, 12, "options").map(value => text(value, 48, "options")) })),
        variants: array(input.variants, 100, "variants").map((row, index) => ({
            optionValues: array(row?.optionValues, 3, "options").map(value => text(value, 48, "options")),
            sku: text(row?.sku, 64, `variants.${index}.sku`), price: priceText(row?.price, `variants.${index}.price`),
            active: row?.active !== false, imageIds: imageIds(row?.imageIds, `variants.${index}.images`),
        })),
        imageIds: imageIds(input.imageIds, "images"), coverId: text(input.coverId, 36, "images"),
    };
}

function requireId(id) { if (!uuid.test(id)) invalid("draft", "Invalid draft reference."); }
async function owned(Draft, id, actor, session = null) {
    requireId(id);
    const draft = await Draft.findOne({ _id: id, owner: actor._id }).session(session).lean();
    if (!draft) invalid("draft", "Draft not found.", 404);
    return draft;
}

export async function listDrafts(actor) {
    return models().Draft.find({ owner: actor._id, productId: null }).select("data.name updatedAt").sort({ updatedAt: -1 }).limit(50).lean();
}

export async function readDraft(id, actor) {
    const { Draft, Upload } = models();
    const draft = await owned(Draft, id, actor);
    const uploads = await Upload.find({ draftId: id, status: "ready" }).select("assetId image -_id").lean();
    return { ...draft, uploads };
}

export async function saveDraft(id, actor, input, revision) {
    requireId(id);
    if (!Number.isSafeInteger(revision) || revision < 0) invalid("draft", "Reload the latest draft before saving.", 409);
    const data = normalizeDraft(input);
    const { Draft } = models();
    if (revision === 0) {
        try { return await Draft.create({ _id: id, owner: actor._id, data }); }
        catch (error) { if (error.code !== 11000) throw error; }
    } else {
        const saved = await Draft.findOneAndUpdate({ _id: id, owner: actor._id, revision, productId: null },
            { $set: { data }, $inc: { revision: 1 } }, { returnDocument: "after" }).lean();
        if (saved) return saved;
    }
    const existing = await owned(Draft, id, actor);
    if (!existing.productId && JSON.stringify(normalizeDraft(existing.data)) === JSON.stringify(data)) return existing;
    invalid("draft", "This draft has changed. Reopen it before saving again.", 409);
}

export async function uploadDraftImage(id, assetId, actor, file) {
    requireId(assetId);
    if (!file) invalid("images", "Choose an image to upload.");
    const { Draft, Upload } = models();
    const draft = await owned(Draft, id, actor);
    const key = `${id}:${assetId}`;
    const hash = createHash("sha256").update(file.buffer).digest("hex");
    const now = new Date();
    const lease = randomUUID();
    const expiresAt = new Date(Date.now() + 120000);
    let claimed;
    const existing = await Upload.findById(key).lean();
    if (existing?.hash === hash && existing.status === "ready") return { assetId, image: existing.image };
    if (draft.productId) invalid("images", "This draft has already been published.", 409);
    if (existing) {
        claimed = await Upload.findOneAndUpdate({ _id: key, hash, $or: [{ status: "failed" }, { status: "pending", expiresAt: { $lte: now } }] },
            { $set: { status: "pending", lease, expiresAt } });
    } else {
        if (await Upload.countDocuments({ draftId: id }) >= 25) invalid("images", "This draft has reached its upload limit. Start a new draft to upload more images.");
        try { claimed = await Upload.create({ _id: key, draftId: id, assetId, hash, status: "pending", lease, expiresAt }); }
        catch (error) { if (error.code !== 11000) throw error; }
    }
    if (!claimed) invalid("images", "An image upload is in progress or the same reference contains a different file. Retry with the original file.", 409);
    let uploaded;
    try {
        uploaded = await imagekit.files.upload({ file: file.buffer.toString("base64"), fileName: file.originalname, folder: imageFolders.products, useUniqueFileName: true });
        const { fileId, filePath, url } = uploaded;
        if (!fileId || !filePath || !url) throw new Error("Incomplete upload result");
        const image = { fileId, filePath, url };
        const saved = await Upload.updateOne({ _id: key, lease, status: "pending" }, { $set: { image, status: "ready" } });
        if (!saved.modifiedCount) throw new Error("Upload lease expired");
        return { assetId, image };
    } catch (error) {
        safeError("draft_image_upload_failed", error);
        // The update may have committed before a lost acknowledgement. Preserve that receipt.
        const recorded = await Upload.findById(key).lean();
        if (recorded?.status === "ready" && recorded.image?.fileId === uploaded?.fileId) return { assetId, image: recorded.image };
        if (uploaded?.fileId) await imagekit.files.delete(uploaded.fileId).catch(error => safeError("draft_image_cleanup_failed", error));
        await Upload.updateOne({ _id: key, lease, status: "pending" }, { $set: { status: "failed" } });
        invalid("images", "Image upload failed. Retry this image.", 422);
    }
}

const normalized = value => value.trim().toLowerCase();
function validPrice(value, field) {
    if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim()) || !Number.isSafeInteger(Math.round(Number(value) * 100)))
        invalid(field, "Enter a valid PKR price with up to two decimal places.");
    return Number(value);
}
function validSku(value, field) {
    const sku = normalizeSku(value);
    if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(sku)) invalid(field, "Enter a SKU using letters, numbers, dots, underscores or hyphens.");
    return sku;
}

function publishVariants(data, images) {
    if (data.optionInputs) invalid("options", "Preview option changes before publishing.");
    const options = data.options.map(option => ({ name: option.name.trim(), values: option.values.map(value => value.trim()) }));
    if (!options.length || new Set(options.map(option => normalized(option.name))).size !== options.length || options.some(option =>
        !option.name || !option.values.length || option.values.some(value => !value) || new Set(option.values.map(normalized)).size !== option.values.length))
        invalid("options", "Enter distinct option names and values.");
    if (!data.variants.some(row => row.active)) invalid("variants", "Select at least one active variant.");
    const combinations = new Set();
    const assigned = new Set();
    const variants = data.variants.map((row, index) => {
        const field = `variants.${index}`;
        const values = options.map((option, position) => option.values.find(value => normalized(value) === normalized(row.optionValues[position] ?? "")));
        const key = JSON.stringify(values.map(value => value && normalized(value)));
        if (row.optionValues.length !== options.length || values.some(value => !value) || combinations.has(key))
            invalid(`${field}.options`, "Each variant must use a different valid option combination.");
        combinations.add(key);
        const imageIndices = row.imageIds.map(id => {
            const imageIndex = images.findIndex(image => image.assetId === id);
            if (imageIndex < 0 || assigned.has(id)) invalid(`${field}.images`, "Assign only gallery images that are not assigned to another variant.");
            assigned.add(id);
            return imageIndex;
        });
        return { name: values.join(" / "), optionValues: values, sku: validSku(row.sku, `${field}.sku`), price: validPrice(row.price, `${field}.price`),
            stock: 0, lowStock: 5, active: row.active, imageIds: imageIndices.map(i => images[i].image.fileId), imageIndices, imageIndex: imageIndices[0] ?? 0 };
    });
    return { options, variants };
}

export async function publishDraft(id, actor, revision) {
    const { Product, Draft, Upload } = models();
    await prepareBusinessRecords();
    let slugField = "name";
    try {
        return await Product.db.transaction(async session => {
            const draft = await owned(Draft, id, actor, session);
            if (draft.productId) return draft.productId;
            if (draft.revision !== revision) invalid("draft", "Save the latest draft before publishing.", 409);
            const data = draft.data;
            const name = data.name.trim();
            if (!name) invalid("name", "Enter a product name.");
            slugField = data.slug ? "slug" : "name";
            if (data.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug))
                invalid("slug", "Use lowercase letters, numbers and single hyphens in the slug.");
            const details = (data.details ?? []).map((detail, index) => {
                const title = detail.title.trim();
                if (!title) invalid(`details.${index}`, `Enter a title for description section ${index + 1}.`);
                return { ...detail, title };
            });
            if (!objectId.test(data.category) || !await getLocalCategoryModel().exists({ _id: data.category }).session(session)) invalid("category", "Choose an existing category.");
            if (data.vendor && (!objectId.test(data.vendor) || !await getLocalVendorModel().exists({ _id: data.vendor }).session(session))) invalid("vendor", "Choose an existing vendor.");
            if (typeof data.requiresPrescription !== "boolean") invalid("requiresPrescription", "Choose whether a prescription is required.");
            const gallery = new Set(data.imageIds);
            if (!gallery.has(data.coverId) || gallery.size !== data.imageIds.length) invalid("images", "Upload at least one image and select a cover image.");
            const media = await Upload.find({ draftId: id, assetId: { $in: data.imageIds }, status: "ready" }).session(session).lean();
            if (media.length !== gallery.size) invalid("images", "Wait for all selected images to upload before publishing.");
            const ordered = [data.coverId, ...data.imageIds.filter(image => image !== data.coverId)].map(assetId => media.find(image => image.assetId === assetId));
            const config = data.mode === "variants" ? publishVariants(data, ordered) : { variants: [], sku: validSku(data.sku, "sku") };
            const price = data.mode === "simple" ? validPrice(data.price, "price") : Math.min(...config.variants.filter(row => row.active).map(row => row.price));
            const slug = data.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || undefined;
            const product = new Product({ ...config, name, slug, category: data.category, vendor: data.vendor || null,
                description: data.description, productType: data.productType, badges: data.badges, details,
                requiresPrescription: data.requiresPrescription, catalogMode: data.mode,
                hasVariants: data.mode === "variants", price, lowStock: 5, stock: 0, images: ordered.map(row => row.image),
                image: ordered[0].image.filePath, imagekitFileId: ordered[0].image.fileId });
            // Claim the draft before writing SKU records so concurrent publishes serialize on this draft.
            await Draft.updateOne({ _id: id, revision, productId: null }, { $set: { productId: product._id } }, { session });
            const skus = data.mode === "simple" ? [{ sku: product.sku, field: "sku" }] : product.variants.map((row, index) => ({ sku: row.sku, variantId: row._id, field: `variants.${index}.sku` }));
            await claimCatalogSkus(Product, product, skus, session);
            await product.save({ session });
            await recordEvent(session, { key: `catalog:${product._id}:created`, aggregate: "product", recordId: product._id, action: "created", actor: actor._id });
            return product._id;
        });
    } catch (error) {
        if (error.code === 11000 && error.keyPattern?.slug) invalid(slugField, "This product URL is already in use. Choose a different slug.", 409);
        throw error;
    }
}
