import { isProductSlug, productIdPattern } from "./productSlug.js";

export const isCategorySlug = isProductSlug;
export const isCategoryId = value => typeof value === "string" && productIdPattern.test(value);

export function categorySlug(name, id) {
    const value = String(name).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
    return isCategorySlug(value) ? value : "category-" + id;
}

export function categorySlugWithSuffix(base, suffix) {
    return base.slice(0, 119 - suffix.length).replace(/-+$/g, "") + "-" + suffix;
}

export function planCategorySlugs(categories) {
    const existing = new Set(categories.map(category => category.slug).filter(isCategorySlug));
    const byId = new Map(categories.map(category => [String(category._id), category]));
    return categories.filter(category => !isCategorySlug(category.slug)).map(category => {
        const base = categorySlug(category.name, category._id);
        const parent = byId.get(String(category.parentId));
        let slug = base;
        if (existing.has(slug) && parent) {
            slug = categorySlugWithSuffix(base, categorySlug(parent.name, parent._id).slice(0, 45));
        }
        for (let number = 0; existing.has(slug); number++) {
            slug = categorySlugWithSuffix(base, category._id + (number ? "-" + number : ""));
        }
        existing.add(slug);
        return { _id: category._id, previous: category.slug, hasSlug: Object.hasOwn(category, "slug"), slug };
    });
}
