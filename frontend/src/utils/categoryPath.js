export function categoryPath(category) {
    const slug = category?.slug;
    if (typeof slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "/categories/" + slug;
    return category?._id ? "/products?" + new URLSearchParams({ category: category._id }) : "/categories";
}

export function requiresCategoryRedirect(path) {
    if (typeof path !== "string" || !path.startsWith("/products?")) return false;
    const values = new URLSearchParams(path.slice("/products?".length)).getAll("category");
    return values.length === 1 && /^[a-f0-9]{24}$/i.test(values[0]);
}
