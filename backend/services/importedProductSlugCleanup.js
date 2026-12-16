import { isProductSlug, makeProductSlug, productImportSuffix } from "../utils/productSlug.js";

export function planImportedProductSlugCleanup(products, suffix = productImportSuffix, eligible = () => true) {
    const reserved = new Set(products.flatMap(({ slug, legacySlugs = [] }) => [slug, ...legacySlugs]));
    return products.filter(product => eligible(product) && isProductSlug(product.slug) && suffix.test(product.slug)).map(product => {
        const base = product.slug.replace(suffix, "");
        const additions = [product.packSize, product.sku]
            .filter(value => typeof value === "string" && value.trim() && !/^(?:MED|COS|MEDDEV)-XLS-/i.test(value))
            .map(value => makeProductSlug(value, product._id))
            .filter(value => value !== "product-" + product._id);
        const choices = [base, ...additions.map(value => base + "-" + value)];
        const slug = choices.find(candidate => isProductSlug(candidate) && !reserved.has(candidate));
        if (!slug) throw new Error("No readable unique slug for " + product.slug);
        reserved.add(slug);
        return { _id: product._id, previous: product.slug, slug };
    });
}
