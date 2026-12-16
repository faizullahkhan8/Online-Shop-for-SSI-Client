import { distinctProductSlug, isProductSlug, makeProductSlug } from "../utils/productSlug.js";

export function planSlugBackfill(products) {
    const taken = new Set();
    for (const product of products) {
        if (!isProductSlug(product.slug)) continue;
        if (taken.has(product.slug)) throw new Error("Duplicate existing product slug");
        taken.add(product.slug);
    }
    return products.flatMap(product => {
        if (isProductSlug(product.slug)) return [];
        const base = makeProductSlug(product.slug || product.name, product._id);
        let slug = base;
        for (let attempt = 0; taken.has(slug); attempt++) {
            slug = distinctProductSlug(base, product._id, attempt);
        }
        taken.add(slug);
        return [{ _id: product._id, previous: product.slug, hadSlug: Object.hasOwn(product, "slug"), slug }];
    });
}
