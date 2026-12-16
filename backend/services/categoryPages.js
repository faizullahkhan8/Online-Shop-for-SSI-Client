import { getLocalCategoryModel, getLocalProductModel } from "../config/localDb.js";
import { isCategoryId, isCategorySlug } from "../utils/categorySlug.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

const fields = "name slug parentId";
const active = { isActive: { $ne: false } };
const noCategory = () => new ErrorResponse("Category not found", 404);

export async function catalogCategory(reference) {
    const key = typeof reference === "string" ? reference.toLowerCase() : "";
    const match = isCategoryId(key) ? { _id: key } : isCategorySlug(key) ? { slug: key } : null;
    if (!match) throw noCategory();
    const Category = getLocalCategoryModel();
    const category = await Category.findOne({ ...active, ...match }).select(fields).lean();
    if (!category?.slug) throw noCategory();

    const ancestors = [];
    const seen = new Set([String(category._id)]);
    let parentId = category.parentId;
    while (parentId) {
        const id = String(parentId);
        if (seen.has(id)) throw noCategory();
        seen.add(id);
        const parent = await Category.findOne({ ...active, _id: parentId }).select(fields).lean();
        if (!parent?.slug) throw noCategory();
        ancestors.unshift(parent);
        parentId = parent.parentId;
    }
    const children = await Category.find({ ...active, parentId: category._id, slug: { $type: "string" } })
        .select(fields).sort({ name: 1, _id: 1 }).lean();

    return { category, ancestors, children };
}

export async function categorySitemapEntries() {
    const [categories, inventory] = await Promise.all([
        getLocalCategoryModel().find(active).select(fields).sort({ name: 1, _id: 1 }).lean(),
        getLocalProductModel().aggregate([
            { $match: { isArchived: { $ne: true } } },
            { $group: { _id: "$category", count: { $sum: 1 } } },
        ]).option({ maxTimeMS: 3000 }),
    ]);
    const byId = new Map(categories.filter(category => isCategorySlug(category.slug))
        .map(category => [String(category._id), category]));
    const counts = new Map();
    for (const line of inventory) {
        const path = new Set();
        let id = String(line._id);
        while (id && byId.has(id) && !path.has(id)) {
            path.add(id);
            id = byId.get(id).parentId ? String(byId.get(id).parentId) : "";
        }
        if (id) continue;
        for (const node of path) counts.set(node, (counts.get(node) || 0) + line.count);
    }
    return categories.filter(category => counts.has(String(category._id)))
        .map(category => ({ ...category, count: counts.get(String(category._id)) }));
}

export function descendantCategoryIds(categoryId, categories) {
    const ids = new Set([String(categoryId)]);
    let previous;
    do {
        previous = ids.size;
        categories.forEach(node => { if (ids.has(String(node.parentId))) ids.add(String(node._id)); });
    } while (ids.size > previous);
    return [...ids];
}

export async function categorySeoProducts(categoryId, { page, limit, skip }) {
    const children = await getLocalCategoryModel().find(active).select("parentId").lean();
    const Product = getLocalProductModel();
    const match = { category: { $in: descendantCategoryIds(categoryId, children) }, isArchived: { $ne: true } };
    const [products, total] = await Promise.all([
        Product.find(match).select("name slug").sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
        Product.countDocuments(match),
    ]);
    return { products, total, page, totalPages: Math.ceil(total / limit) };
}
