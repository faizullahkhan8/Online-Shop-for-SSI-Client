export const PLACEHOLDERS = {
    product: "/assets/images/zada-logo.webp",
    banner: "https://placehold.co/1200x400/F2F8ED/7ec142?text=Banner+Image",
    carousel: "https://placehold.co/1200x600/F2F8ED/7ec142?text=Slide",
    avatar: "https://placehold.co/200x200/F2F8ED/7ec142?text=User",
    vendor: "https://placehold.co/200x200/F2F8ED/7ec142?text=Vendor",
    category: "https://placehold.co/300x300/F2F8ED/7ec142?text=Category",
    default: "/assets/images/zada-logo.webp"
};

export const getImageUrl = (img, type = "default") => {
    if (!img) return PLACEHOLDERS[type] || PLACEHOLDERS.default;
    if (typeof img !== "string") return PLACEHOLDERS[type] || PLACEHOLDERS.default;
    if (/^\/?assets\//.test(img) || img === "/logo.png" || img === "logo.png" || img === "/vite.svg" || img === "vite.svg") {
        return `/${img.replace(/^\/+/, "")}`;
    }
    if (
        img.startsWith("http://") ||
        img.startsWith("https://") ||
        img.startsWith("blob:") ||
        img.startsWith("data:")
    ) {
        return img;
    }
    const endpoint = import.meta.env?.VITE_IMAGEKIT_URL_ENDPOINT;
    if (endpoint) {
        return `${endpoint.replace(/\/+$/, "")}/${img.replace(/^\/+/, "")}`;
    }
    return img;
};

export function getSizedImage(img, type, widths, sizes) {
    const src = getImageUrl(img, type);
    if (!src.startsWith("https://ik.imagekit.io/")) return { src };

    const url = new URL(src);
    if (url.searchParams.has("tr") || url.searchParams.has("ik-s") || url.pathname.includes("/tr:")) return { src };
    const resized = width => {
        url.searchParams.set("tr", `w-${width},q-75,c-at_max`);
        return url.href;
    };
    return {
        src: resized(widths[0]),
        ...(sizes && { srcSet: widths.map(width => `${resized(width)} ${width}w`).join(", "), sizes }),
    };
}

export const handleImageError = (e, type = "default") => {
    const fallback = PLACEHOLDERS[type] || PLACEHOLDERS.default;
    const image = e.currentTarget;
    if (image.getAttribute("src") === fallback) return;
    image.removeAttribute("srcset");
    image.src = fallback;
};
