export const isProductId = value => typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);
const usableSlug = value => typeof value === "string" && value.length <= 120
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && !isProductId(value);

export function requiresProductRedirect(product) {
    return !usableSlug(product?.slug) && isProductId(product?._id || product?.id || product);
}

export function productPath(product) {
    const reference = usableSlug(product?.slug) ? product.slug : (product?._id || product?.id || product);
    return typeof reference === "string" && (usableSlug(reference) || isProductId(reference))
        ? "/product/" + reference : "/products";
}
