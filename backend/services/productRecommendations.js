import { Types } from "mongoose";
import { getLocalCategoryModel, getLocalOrderModel, getLocalProductModel } from "../config/localDb.js";
import { searchCatalog } from "./catalogSearch.js";

const medicineCategory = /\b(?:medicines?|medications?|pharmaceuticals?|prescriptions?|otc)\b/i;
const publicProduct = {
    isArchived: { $ne: true },
    requiresPrescription: { $ne: true },
    sku: { $not: /^MED-XLS-/i },
    productType: { $not: /\b(?:medicines?|medications?|pharmaceuticals?|prescriptions?)\b/i },
};

function isRecommendationCategory(categoryId, categories) {
    const seen = new Set();
    while (categoryId) {
        const key = String(categoryId);
        const category = categories.get(key);
        if (seen.has(key) || !category || category.isActive === false || medicineCategory.test(category.name)) return false;
        seen.add(key);
        categoryId = category.parentId;
    }
    return seen.size > 0;
}

function coPurchasePipeline(id, since) {
    return [
        { $match: {
            status: "delivered", isDeleted: { $ne: true }, prescriptionId: null,
            userId: { $type: "objectId" }, createdAt: { $gte: since },
            items: { $elemMatch: { product: id, status: { $ne: "cancelled" }, quantity: { $gt: 0 } } },
        } },
        { $sort: { createdAt: -1 } },
        { $limit: 300 },
        { $project: { userId: 1, "items.product": 1, "items.status": 1, "items.quantity": 1 } },
        { $unwind: "$items" },
        { $match: { "items.product": { $type: "objectId", $ne: id }, "items.status": { $ne: "cancelled" }, "items.quantity": { $gt: 0 } } },
        { $group: { _id: { product: "$items.product", buyer: "$userId" } } },
        { $group: { _id: "$_id.product", buyers: { $sum: 1 } } },
        { $match: { buyers: { $gte: 3 } } },
        { $sort: { buyers: -1, _id: 1 } },
        { $limit: 16 },
        { $project: { _id: 1 } },
    ];
}

export async function getRecommendations(productId) {
    const Product = getLocalProductModel();
    const Order = getLocalOrderModel();
    const id = new Types.ObjectId(productId);
    const empty = { boughtTogether: [], related: [] };
    const [product, categories] = await Promise.all([
        Product.findOne({ ...publicProduct, _id: id }).select("category brand tags stock hasVariants variants._id").lean(),
        getLocalCategoryModel().find({}).select("name parentId isActive").maxTimeMS(1500).lean(),
    ]);
    const categoryIndex = new Map(categories.map(category => [String(category._id), category]));
    if (!product || !isRecommendationCategory(product.category, categoryIndex)) return empty;

    const simpleAndInStock = { stock: { $gt: 0 }, "variants.0": { $exists: false }, hasVariants: { $ne: true } };
    const canBundle = Order && product.stock > 0 && !product.hasVariants && !product.variants?.length;
    const since = new Date(Date.now() - 180 * 86400000);
    const [related, pairs] = await Promise.all([
        Product.aggregate([
            { $match: { ...publicProduct, category: product.category, _id: { $ne: id }, stock: { $gt: 0 } } },
            { $project: {
                sameBrand: { $and: [Boolean(product.brand), { $eq: ["$brand", { $literal: product.brand ?? "" }] }] },
                sharedTags: { $size: { $setIntersection: [{ $ifNull: ["$tags", []] }, { $literal: product.tags ?? [] }] } },
                sold: 1,
            } },
            { $sort: { sharedTags: -1, sameBrand: -1, sold: -1, _id: 1 } },
            { $limit: 24 },
        ]).option({ maxTimeMS: 1500 }),
        canBundle ? Order.aggregate(coPurchasePipeline(id, since)).option({ maxTimeMS: 1500 }).catch(() => []) : [],
    ]);
    const pairIds = pairs.map(pair => pair._id);
    const companions = pairIds.length ? await Product.find({ ...publicProduct, ...simpleAndInStock, _id: { $in: pairIds } })
        .select("category").maxTimeMS(1500).lean() : [];
    const safePairs = new Set(companions.filter(item => isRecommendationCategory(item.category, categoryIndex)).map(item => String(item._id)));
    const rankedPairs = pairIds.map(String).filter(pairId => safePairs.has(pairId));
    const rankedRelated = related.map(item => String(item._id));
    const ids = [...new Set([...rankedPairs, ...rankedRelated])];
    if (!ids.length) return empty;
    const cards = await searchCatalog({ limit: String(ids.length), availability: "in_stock" }, { storefront: true, productIds: ids });
    const byId = new Map(cards.products.filter(item => item.requiresPrescription !== true).map(item => [String(item._id), item]));
    const boughtTogether = rankedPairs.map(key => byId.get(key)).filter(item => item && !item.hasOptions).slice(0, 2);
    const bundled = new Set(boughtTogether.map(item => String(item._id)));
    return {
        boughtTogether,
        related: rankedRelated.filter(key => !bundled.has(key)).map(key => byId.get(key)).filter(Boolean).slice(0, 6),
    };
}
