export const productIdPattern = /^[0-9a-f]{24}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const medicineImportSuffix = /-med-xls-[a-f0-9]{16}$/;
export const productImportSuffix = /-(?:med|cos|meddev)-xls-[a-f0-9]{16}$/;

export function isProductSlug(value) {
    return typeof value === "string" && value.length <= 120 && slugPattern.test(value) && !productIdPattern.test(value);
}

export function makeProductSlug(text, id) {
    const slug = String(text || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
    if (isProductSlug(slug)) return slug;
    if (productIdPattern.test(slug)) return "product-" + slug;
    return "product-" + id;
}

export function distinctProductSlug(slug, id, sequence = 0) {
    const suffix = "-" + id + (sequence ? "-" + sequence : "");
    return slug.slice(0, 120 - suffix.length).replace(/-+$/g, "") + suffix;
}
