import { createHash } from "node:crypto";
import { getLocalPrescriptionModel, getLocalProductModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const objectId = /^[0-9a-f]{24}$/i;

export function checkoutQuantities(items) {
    if (!Array.isArray(items) || !items.length) throw new ErrorResponse("Add items to your order", 400);
    const quantities = new Map();
    for (const item of items) {
        if (!item || typeof item.product !== "string" || !objectId.test(item.product)) {
            throw new ErrorResponse("Invalid product ID", 400);
        }
        const quantity = Number(item.quantity);
        if (!["number", "string"].includes(typeof item.quantity) || !Number.isSafeInteger(quantity) || quantity <= 0) {
            throw new ErrorResponse("Item quantity must be a positive integer", 400);
        }
        if (item.variantId != null && (typeof item.variantId !== "string" || !objectId.test(item.variantId))) {
            throw new ErrorResponse("Invalid variant ID", 400);
        }
        const key = lineKey(item);
        const combined = (quantities.get(key) || 0) + quantity;
        if (!Number.isSafeInteger(combined)) throw new ErrorResponse("Invalid quantity", 400);
        quantities.set(key, combined);
    }
    return [...quantities].sort();
}

const lineKey = ({ product, variantId }) => `${product}${variantId ? `:${variantId}` : ""}`.toLowerCase();

export function prescriptionSignature(items) {
    const lines = items.map(item => [lineKey(item), item.quantity]).sort();
    return createHash("sha256").update(JSON.stringify(lines)).digest("hex");
}

export function assertPrescriptionClassified(product) {
    if (process.env.REQUIRE_PRESCRIPTION_CLASSIFICATION === "true" && typeof product.requiresPrescription !== "boolean") {
        throw new ErrorResponse(`${product.name} is awaiting prescription classification. Contact the pharmacy or remove it from your order.`, 409);
    }
}

export async function restrictedCheckoutItems(items) {
    if (!Array.isArray(items) || items.length > 100) throw new ErrorResponse("Provide up to 100 order items", 400);
    const quantities = checkoutQuantities(items);
    const products = await getLocalProductModel().find({
        _id: { $in: [...new Set(quantities.map(([key]) => key.split(":")[0]))] },
        isArchived: { $ne: true },
    }).select("name requiresPrescription variants._id variants.name variants.active").lean();
    const byId = new Map(products.map(product => [String(product._id), product]));
    const required = [];
    for (const [key, quantity] of quantities) {
        const [productId, variantId] = key.split(":");
        const product = byId.get(productId);
        if (!product) throw new ErrorResponse("A selected product is unavailable. Review your cart.", 409);
        assertPrescriptionClassified(product);
        if (!product.requiresPrescription) continue;
        const variants = product.variants || [];
        const variant = variants.find(entry => String(entry._id) === variantId && entry.active !== false);
        if ((variants.length || variantId) && !variant) throw new ErrorResponse("Choose an available product variant.", 409);
        required.push({ product: productId, variantId, name: product.name, variantName: variant?.name, quantity });
    }
    return required;
}

const availableRequest = (userId, items) => ({
    userId, checkoutSignature: prescriptionSignature(items),
    isArchived: { $ne: true }, consumedOrder: null,
});

export async function checkoutPrescriptionStatus(userId, items) {
    if (!items.length) return "not_required";
    const model = getLocalPrescriptionModel();
    const filter = availableRequest(userId, items);
    if (await model.exists({ ...filter, status: "completed", approvedAt: { $type: "date" } })) return "approved";
    if (await model.exists({ ...filter, status: { $in: ["pending", "processing"] } })) return "pending";
    if (await model.exists({ ...filter, status: "rejected" })) return "rejected";
    return "required";
}

export async function consumeCheckoutPrescription(session, userId, items, orderId) {
    if (!items.length) return;
    const approval = await getLocalPrescriptionModel().findOneAndUpdate({
        ...availableRequest(userId, items), status: "completed", approvedAt: { $type: "date" },
    }, { $set: { consumedOrder: orderId, checkoutActive: false } }, { session, sort: { approvedAt: 1 } }).select("_id");
    if (!approval) throw new ErrorResponse("An approved prescription is required for these products and quantities. Review your cart and prescription status.", 409);
    return approval._id;
}
