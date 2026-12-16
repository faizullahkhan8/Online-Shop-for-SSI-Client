import { categoryPath } from "./categoryPath.js";

const categoryNameOrder = new Intl.Collator("en", { sensitivity: "base" });

export function formatCategoryName(name) {
    return name
        .replace(/(^|[\s(/&-])\p{Ll}/gu, start => start.toUpperCase())
        .replace(/\botc\b/gi, "OTC");
}

export function buildCategoryDirectory(categories) {
    const childrenByParent = new Map();
    for (const category of categories) {
        if (category.isActive === false) continue;
        const parentId = category.parentId?._id ?? category.parentId ?? null;
        const siblings = childrenByParent.get(parentId) || [];
        siblings.push(category);
        childrenByParent.set(parentId, siblings);
    }

    // Starting at the roots also excludes branches with a hidden or missing parent.
    function buildChildren(parentId, parentName = "") {
        return (childrenByParent.get(parentId) || [])
            .sort((first, second) => categoryNameOrder.compare(first.name, second.name))
            .map(category => {
                const name = formatCategoryName(category.name);
                return { ...category, name, parentName, children: buildChildren(category._id, name) };
            });
    }

    return buildChildren(null);
}

export function findCategoryTrail(categories, categoryId) {
    for (const category of categories) {
        if (category._id === categoryId) return [category];
        const trail = findCategoryTrail(category.children, categoryId);
        if (trail.length) return [category, ...trail];
    }

    return [];
}

export function categoryBrowsePath(categoryId) {
    return categoryId ? "/categories?" + new URLSearchParams({ parent: categoryId }) : "/categories";
}

export function categoryCardPath(category) {
    return category.slug ? categoryPath(category) : category.children.length > 0 ? categoryBrowsePath(category._id) : categoryProductsPath(category._id);
}

export function searchCategoryDirectory(categories, search) {
    const term = search.trim().toLowerCase();
    if (!term) return categories;

    return categories.flatMap(category => [
        ...(category.name.toLowerCase().includes(term) ? [category] : []),
        ...searchCategoryDirectory(category.children, term),
    ]);
}

export function categoryProductsPath(categoryId) {
    return "/products?" + new URLSearchParams({ category: categoryId });
}
