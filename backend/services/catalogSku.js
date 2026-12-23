import { Schema } from "mongoose";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const schema = new Schema({ _id: String, productId: Schema.Types.ObjectId, variantId: Schema.Types.ObjectId });
export const normalizeSku = value => typeof value === "string" ? value.trim().toUpperCase() : "";

export function catalogError(message, status, field) {
    const error = new ErrorResponse(message, status);
    error.field = field;
    return error;
}

export async function claimCatalogSkus(Product, product, rows, session) {
    const codes = rows.filter(row => normalizeSku(row.sku));
    if (!codes.length) return;
    const Registry = Product.db.models.CatalogSku ?? Product.db.model("CatalogSku", schema);
    const seen = new Set();
    for (const row of codes) {
        const sku = normalizeSku(row.sku);
        if (seen.has(sku)) throw catalogError(`SKU ${sku} is used more than once.`, 409, row.field);
        seen.add(sku);
        const pattern = new RegExp(`^\\s*${sku.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&")}\\s*$`, "i");
        const collision = await Product.exists({ _id: { $ne: product._id }, $or: [{ sku: pattern }, { "variants.sku": pattern }] }).session(session);
        if (collision) throw catalogError(`SKU ${sku} already belongs to another product.`, 409, row.field);
        const owner = await Registry.findById(sku).session(session);
        if (owner && (String(owner.productId) !== String(product._id) || String(owner.variantId ?? "") !== String(row.variantId ?? "")))
            throw catalogError(`SKU ${sku} is already assigned.`, 409, row.field);
        if (!owner) {
            try { await Registry.create([{ _id: sku, productId: product._id, variantId: row.variantId }], { session }); }
            catch (error) {
                if (error.code !== 11000) throw error;
                throw catalogError(`SKU ${sku} was assigned by another save. Choose a different SKU.`, 409, row.field);
            }
        }
    }
}
