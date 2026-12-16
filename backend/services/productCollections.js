import { getLocalCategoryModel, getLocalProductCollectionModel, getLocalProductModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

export const isCollectionId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
export const isCollectionSlug = value => typeof value === "string" && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
export const collectionSlug = title => title.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-").slice(0, 100).replace(/^-+|-+$/g, "");
export const collectionFields = "title slug description curator coverImage visibility";

export async function getCollectionBySlug(slug, visibility, fields = collectionFields + " productIds") {
    if (!isCollectionSlug(slug)) return null;
    return getLocalProductCollectionModel().findOne({ slug, ...(visibility && { visibility }) }).select(fields).lean();
}

export async function collectionCategories(productIds) {
    if (!productIds.length) return [];
    const categories = await getLocalProductModel().aggregate([
        { $match: { _id: { $in: productIds }, isArchived: { $ne: true } } },
        { $group: { _id: "$category" } },
        { $lookup: { from: getLocalCategoryModel().collection.name, localField: "_id", foreignField: "_id", as: "category" } },
        { $unwind: "$category" },
        { $match: { "category.isActive": { $ne: false } } },
        { $project: { _id: 0, value: { $toString: "$_id" }, label: "$category.name" } },
    ]);
    return categories.sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value));
}

export async function activeCollectionRails(ids) {
    if (!ids.length) return new Map();
    const collections = await getLocalProductCollectionModel().find({
        _id: { $in: ids }, visibility: "discoverable",
    }).select("title slug productIds").lean();
    const productIds = [...new Set(collections.flatMap(collection => collection.productIds.map(String)))];
    const products = productIds.length ? await getLocalProductModel()
        .find({ _id: { $in: productIds }, isArchived: { $ne: true } }).select("_id").lean() : [];
    const available = new Set(products.map(product => String(product._id)));
    return new Map(collections.map(collection => [String(collection._id), {
        title: collection.title,
        slug: collection.slug,
        productIds: collection.productIds.map(String).filter(id => available.has(id)),
    }]));
}

export const collectionNotFound = () => new ErrorResponse("Collection not found", 404);
