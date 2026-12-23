import { getLocalOrderModel, getLocalProductModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { businessModels, prepareBusinessRecords, recordEvent, recordMovement } from "./businessRecords.js";
import { claimCatalogSkus, normalizeSku } from "./catalogSku.js";

const revision = product => product.revision || 0;
export async function editCatalog(id, data, actor) {
    if (data.requiresPrescription !== undefined && typeof data.requiresPrescription !== "boolean") {
        throw new ErrorResponse("Choose whether a prescription is required", 400);
    }
    const Product = getLocalProductModel();
    await prepareBusinessRecords();
    return Product.db.transaction(async session => {
        const product = await Product.findOne({ _id: id, isArchived: { $ne: true } }).session(session);
        if (!product) throw new ErrorResponse("Product not found", 404);
        if (data.revision !== undefined && Number(data.revision) !== revision(product)) throw new ErrorResponse("Product changed. Reload before saving", 409);
        if (data.stock !== undefined && Number(data.stock) !== product.stock) throw new ErrorResponse("Stock changed or requires an adjustment. Reload and use Adjust stock", 409);
        const oldVariants = new Map(product.variants.map(variant => [String(variant._id), variant]));
        if (Array.isArray(data.variants)) {
            const retained = new Set(data.variants.filter(v => v._id).map(v => String(v._id)));
            const removed = product.variants.filter(v => !retained.has(String(v._id))).map(v => v._id);
            if (product.catalogMode && (removed.length || retained.size !== data.variants.length))
                throw new ErrorResponse("Keep the published variant combinations. You can deactivate a variant instead.", 409);
            if (removed.length && await getLocalOrderModel().exists({ items: { $elemMatch: { product: product._id, variantId: { $in: removed } } } }).session(session)) throw new ErrorResponse("An ordered variant cannot be removed. Mark it inactive instead", 409);
            for (const variant of data.variants) {
                const old = variant._id && oldVariants.get(String(variant._id));
                if (variant._id && !old) throw new ErrorResponse("Unknown variant. Reload the product", 409);
                if (old && variant.stock !== undefined && Number(variant.stock) !== old.stock) throw new ErrorResponse("Variant stock changed or requires an adjustment. Reload and use Adjust stock", 409);
                if (old) variant.stock = old.stock;
                if (old && product.catalogMode) {
                    if (normalizeSku(variant.sku) !== normalizeSku(old.sku)) throw new ErrorResponse("Published variant SKUs cannot be changed here.", 409);
                    variant.sku = old.sku;
                    variant.name = old.name;
                    variant.optionValues = old.optionValues;
                }
            }
        }
        const allowed = ["name", "slug", "productType", "vendor", "price", "minPrice", "maxPrice", "description", "details", "badges", "category", "lowStock", "images", "image", "imagekitFileId", "variants", "requiresPrescription"];
        for (const field of allowed) if (data[field] !== undefined) product.set(field, data[field]);
        if (product.catalogMode) {
            const assigned = new Set();
            for (const variant of product.variants) {
                const old = oldVariants.get(String(variant._id));
                const incoming = data.variants?.find(row => String(row._id) === String(variant._id));
                const byIndex = incoming?.imageIndices;
                const ids = byIndex ? byIndex.map(index => product.images[index]?.fileId) : (old?.imageIds ?? []);
                variant.imageIds = ids.filter(id => id && product.images.some(image => image.fileId === id));
                for (const id of variant.imageIds) {
                    if (assigned.has(id)) throw new ErrorResponse("Each image can be assigned to only one variant.", 409);
                    assigned.add(id);
                }
                variant.imageIndices = variant.imageIds.map(id => product.images.findIndex(image => image.fileId === id));
                variant.imageIndex = variant.imageIndices[0] ?? 0;
            }
            if (!product.images.length) throw new ErrorResponse("Keep at least one cover image.", 400);
            product.image = product.images[0].filePath;
            product.imagekitFileId = product.images[0].fileId;
        }
        const changedSkus = product.variants.filter(variant => normalizeSku(variant.sku) !== normalizeSku(oldVariants.get(String(variant._id))?.sku));
        if (changedSkus.some(row => normalizeSku(row.sku) && product.variants.filter(variant => normalizeSku(variant.sku) === normalizeSku(row.sku)).length > 1))
            throw new ErrorResponse("Each variant needs a distinct SKU.", 409);
        await claimCatalogSkus(Product, product, changedSkus.map(row => ({ sku: row.sku, variantId: row._id, field: "variants" })), session);
        const active = product.variants.filter(v => v.active !== false);
        if (product.catalogMode === "variants" && !active.length) throw new ErrorResponse("Keep at least one variant active or archive the product.", 409);
        product.hasVariants = active.length > 0;
        if (active.length) {
            product.price = Math.min(...active.map(v => v.price));
            const total = active.reduce((sum, v) => sum + v.stock, 0);
            const shared = oldVariants.size > 0 && [...oldVariants.values()].every(v => v.stock === 0) && product.stock > 0;
            if (shared && total > 0) throw new ErrorResponse("Adjust shared inventory to zero before introducing variant balances", 409);
            if (!shared) product.stock = total;
        }
        if (product.variants.length && !active.length) product.stock = 0;
        product.revision = revision(product) + 1;
        await product.save({ session });
        for (const variant of product.variants) if (!oldVariants.has(String(variant._id)) && variant.stock) await recordMovement(session, { key: `variant-opening:${variant._id}`, product: product._id, variantId: variant._id, delta: variant.stock, balance: variant.stock, actor: actor._id, reason: "New variant opening balance", sourceType: "catalog", sourceId: String(product._id) });
        await recordEvent(session, { key: `catalog:${id}:${product.revision}`, aggregate: "product", recordId: product._id, actor: actor._id, action: "catalog_edited", details: { revision: product.revision, fields: allowed.filter(field => data[field] !== undefined) } });
        return product;
    });
}

export async function archiveCatalog(id, actor, archived = true) {
    const Product = getLocalProductModel();
    await prepareBusinessRecords();
    return Product.db.transaction(async session => {
        const product = await Product.findById(id).session(session);
        if (!product) throw new ErrorResponse("Product not found", 404);
        if (Boolean(product.isArchived) === archived) return product;
        product.isArchived = archived; product.revision = revision(product) + 1;
        await product.save({ session });
        await recordEvent(session, { key: `catalog:${id}:${product.revision}`, aggregate: "product", recordId: product._id, action: archived ? "archived" : "restored", actor: actor._id });
        return product;
    });
}

export async function adjustInventory(id, actor, data, identity) {
    const { delta, reason, variantId, expectedRevision } = data;
    if (variantId && !/^[a-f0-9]{24}$/i.test(variantId)) throw new ErrorResponse("Invalid variant ID", 400);
    if (!Number.isSafeInteger(delta) || delta === 0 || typeof reason !== "string" || !reason.trim() || reason.length > 1000 || !Number.isSafeInteger(expectedRevision)) throw new ErrorResponse("Provide an integer stock change, reason and current product revision", 400);
    const Product = getLocalProductModel();
    await prepareBusinessRecords();
    const key = `adjust:${identity.checkoutKey}`;
    try { return await Product.db.transaction(async session => {
        const existing = await businessModels().Movement.findOne({ key }).session(session);
        if (existing) {
            if (existing.requestHash !== identity.checkoutHash || String(existing.product) !== id) throw new ErrorResponse("Adjustment key already used for another request", 409);
            return { movement: existing, product: await Product.findById(id).session(session) };
        }
        const product = await Product.findOne({ _id: id, isArchived: { $ne: true } }).session(session);
        if (!product) throw new ErrorResponse("Product not found", 404);
        if (revision(product) !== expectedRevision) throw new ErrorResponse("Inventory changed. Reload before adjusting", 409);
        const variant = variantId ? product.variants.id(variantId) : null;
        if (variantId && !variant) throw new ErrorResponse("Variant not found", 400);
        const shared = product.variants.length > 0 && product.variants.every(v => v.stock === 0) && product.stock > 0;
        if (shared && variant) throw new ErrorResponse("Adjust the shared balance before assigning variant stock", 409);
        if (!variant && (product.catalogMode === "variants" || product.variants.some(v => v.active !== false) && !shared)) throw new ErrorResponse("Choose a variant to adjust", 400);
        const balance = (variant ? variant.stock : product.stock) + delta;
        if (!Number.isSafeInteger(balance) || balance < 0) throw new ErrorResponse("Adjustment would create invalid stock", 409);
        if (variant) {
            variant.stock = balance;
            product.stock = product.variants.filter(v => v.active !== false).reduce((sum, v) => sum + v.stock, 0);
        } else product.stock = balance;
        product.revision = revision(product) + 1;
        await product.save({ session });
        await recordMovement(session, { key, requestHash: identity.checkoutHash, product: product._id, variantId: variant?._id, delta, balance, reason: reason.trim(), actor: actor._id, sourceType: "adjustment", sourceId: String(product._id) });
        return { movement: await businessModels().Movement.findOne({ key }).session(session), product };
    }); } catch (error) {
        if (error.code !== 11000) throw error;
        const movement = await businessModels().Movement.findOne({ key });
        if (!movement || movement.requestHash !== identity.checkoutHash || String(movement.product) !== id) throw new ErrorResponse("Adjustment key conflict", 409);
        return { movement, product: await Product.findById(id) };
    }
}
