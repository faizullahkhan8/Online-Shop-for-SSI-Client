import { Types } from "mongoose";
import { getLocalCategoryModel, getLocalProductModel } from "../config/localDb.js";
import { descendantCategoryIds } from "./categoryPages.js";

const medicineRoot = "medicine";
const escapeRegex = value => value.replace(/[$.*+?^{}()|[\]\\]/g, "\\$&");

async function medicineCatalogFilter() {
    const categories = await getLocalCategoryModel().find({ isActive: { $ne: false } })
        .select("slug parentId").maxTimeMS(1500).lean();
    const root = categories.find(category => category.slug === medicineRoot);
    if (!root) return null;

    const categoryIds = descendantCategoryIds(root._id, categories).map(id => new Types.ObjectId(id));
    return { category: { $in: categoryIds }, isArchived: { $ne: true } };
}

export async function listMedicineNames() {
    const filter = await medicineCatalogFilter();
    if (!filter) return null;

    const rows = await getLocalProductModel().find(filter)
        .select("name -_id").sort({ name: 1, _id: 1 }).maxTimeMS(3000).lean();
    return rows.map(row => row.name);
}

export async function searchMedicineNames(query, limit) {
    if ((query.match(/[\p{L}\p{N}]/gu) || []).length < 2) return [];

    const filter = await medicineCatalogFilter();
    if (!filter) return null;

    const terms = escapeRegex(query)
        .replace(/(?<=\d)\s*(?=(?:mcg|mg|ml|kg|g|iu|units?)\b)/gi, "\\s*")
        .replace(/\s+/gu, "\\s+");
    // A strength-only lookup for 5 mg should not match the tail of 25 mg or 0.5 mg.
    const contains = /^\d/.test(query) ? "(?<![\\d.,])" + terms : terms;
    const nameMatches = regex => ({ $regexMatch: { input: "$name", regex, options: "i" } });

    const rows = await getLocalProductModel().aggregate([
        { $match: { ...filter, name: { $regex: contains, $options: "i" } } },
        { $project: {
            name: 1,
            rank: { $switch: { branches: [
                { case: nameMatches("^" + terms + "$"), then: 0 },
                { case: nameMatches("^" + terms), then: 1 },
            ], default: 2 } },
        } },
        { $sort: { rank: 1, name: 1, _id: 1 } },
        { $limit: limit },
        { $project: { _id: 0, name: 1 } },
    ]).option({ maxTimeMS: 1500 });
    return rows.map(row => row.name);
}
