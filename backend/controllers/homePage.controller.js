import expressAsyncHandler from "express-async-handler";
import { getLocalHomePageModel, getLocalProductModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { DEFAULT_SECTIONS } from "../utils/defaultSections.js";
import { searchCatalog } from "../services/catalogSearch.js";
import { readView } from "../utils/readRepresentation.js";
import { activeCollectionRails, isCollectionId } from "../services/productCollections.js";

const chromeFields = {
    top_micro_bar: "style textLeft textMiddle bgColor textColor phone",
    footer: "description trustBadges copyright socialLinks categoriesLinks categoriesLinksTitle quickLinks quickLinksTitle supportLinks supportLinksTitle contact licenseTitle licenseText policyLinks",
    whatsapp_fab: "phoneNumber message position",
};
const validId = value => /^[a-f0-9]{24}$/i.test(String(value || ""));

function featuredProductConfig(config = {}) {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw new ErrorResponse("Invalid featured product settings", 400);
    }
    const { productId = "", badge = "", shortDescription = "" } = config;
    if (typeof productId !== "string" || (productId && !validId(productId))) {
        throw new ErrorResponse("Choose a valid featured product", 400);
    }
    if (typeof badge !== "string" || badge.length > 64 ||
        typeof shortDescription !== "string" || shortDescription.length > 320) {
        throw new ErrorResponse("Use up to 64 characters for the badge and 320 for the short description", 400);
    }
    return { productId: productId.toLowerCase(), badge: badge.trim(), shortDescription: shortDescription.trim() };
}

// @desc    Get homepage config
// @route   GET /api/homepage
// @access  Public
export const getHomePage = expressAsyncHandler(async (req, res, next) => {
    const HomePageModel = getLocalHomePageModel();
    const ProductModel = getLocalProductModel();
    if (!HomePageModel) return next(new ErrorResponse("HomePage model not found", 500));

    const view = readView(req.query, ["chrome", "storefront", "storefront-rail", "editor"]);
    if (view === "editor") res.set("Cache-Control", "private, no-store");
    const doc = await HomePageModel.findOne({}).select("sections").lean();
    const savedSections = (doc?.sections || DEFAULT_SECTIONS).filter(section => {
        if (view === "chrome") return Object.hasOwn(chromeFields, section.type) && section.isVisible !== false;
        if (view === "storefront" || view === "storefront-rail") return !Object.hasOwn(chromeFields, section.type) && section.isVisible !== false;
        return true;
    });

    if (view === "chrome") {
        const chrome = savedSections.map(({ type, config = {} }) => ({
            type, isVisible: true,
            config: Object.fromEntries(chromeFields[type].split(" ")
                .filter(field => Object.hasOwn(config, field)).map(field => [field, config[field]])),
        }));
        return res.json({ success: true, sections: chrome, isDefault: !doc });
    }

    const hasCollection = section => section.type === "products_grid" && Boolean(section.config?.collectionId);
    const collectionIds = view === "storefront-rail" ? [...new Set(savedSections.filter(hasCollection)
        .map(section => section.config.collectionId).filter(isCollectionId).map(id => id.toLowerCase()))] : [];
    const rails = await activeCollectionRails(collectionIds);
    const sections = savedSections.flatMap(section => {
        if (!hasCollection(section) || view === "editor") return [section];
        const rail = rails.get(String(section.config.collectionId).toLowerCase());
        if (!rail?.productIds.length) return [];
        return [{ ...section, config: {
            ...section.config, title: section.config.title || rail.title,
            ctaText: section.config.ctaText || "View All", ctaLink: "/collections/" + rail.slug,
            selectedProducts: [], selectedProductIds: rail.productIds,
        } }];
    });
    const deferred = section => view === "storefront-rail" && section.type === "products_grid";
    const selectedIds = entries => [...new Set(entries.flatMap(({ config }) =>
        (Array.isArray(config?.selectedProducts) ? config.selectedProducts : [])
            .map(product => product?._id).filter(validId).map(id => String(id).toLowerCase())))];
    const ids = selectedIds(sections.filter(section => !deferred(section)));
    const deferredIds = selectedIds(sections.filter(deferred));
    const available = deferredIds.length && ProductModel
        ? await ProductModel.find({ _id: { $in: deferredIds }, isArchived: { $ne: true } }).select("_id").lean()
        : [];
    const availableIds = new Set(available.map(product => String(product._id)));
    let products = [];
    if (ProductModel && ids.length) {
        if (view) {
            for (let index = 0; index < ids.length; index += 1000) {
                const chunk = ids.slice(index, index + 1000);
                const page = await searchCatalog({ view: "cards", limit: String(chunk.length) }, { productIds: chunk });
                products.push(...page.products);
            }
        } else {
            products = await ProductModel.find({ _id: { $in: ids }, isArchived: { $ne: true } }).lean();
        }
    }

    const productMap = new Map(products.map(product => [String(product._id), product]));
    const hydrated = sections.map(section => {
        if (!Array.isArray(section.config?.selectedProducts)) return section;
        if (deferred(section) && !hasCollection(section)) {
            const productIds = selectedIds([section]).filter(id => availableIds.has(id));
            return { ...section, config: { ...section.config, selectedProducts: [], selectedProductIds: productIds } };
        }
        const selectedProducts = section.config.selectedProducts.flatMap(item => {
            const current = productMap.get(String(item?._id).toLowerCase());
            return current ? [view ? current : { ...item, ...current }] : [];
        });
        return { ...section, config: { ...section.config, selectedProducts } };
    });
    res.json({ success: true, sections: hydrated, isDefault: !doc });
});

export const getHomeProductCards = expressAsyncHandler(async (req, res) => {
    const view = readView(req.query, ["featured"]);
    const requested = typeof req.query.ids === "string" ? req.query.ids.split(",") : [];
    if (!requested.length || requested.length > 6 || !requested.every(validId)) {
        throw new ErrorResponse("Provide up to six valid product IDs", 400);
    }
    const ids = [...new Set(requested.map(id => id.toLowerCase()))];
    const { products } = await searchCatalog({ limit: String(ids.length) }, { storefront: true, productIds: ids });
    const byId = new Map(products.map(product => [String(product._id), product]));
    const orderedProducts = ids.map(id => byId.get(id)).filter(Boolean);
    const cards = view === "featured" ? orderedProducts.map(({
        _id, slug, name, image, price, regularPrice, effectivePrice, effectiveMaxPrice, inStock, stock, hasOptions,
    }) => ({
        _id, slug, name, image, price, regularPrice, effectivePrice, effectiveMaxPrice, inStock, stock, hasOptions,
    })) : orderedProducts;
    res.json({ success: true, products: cards });
});

// @desc    Update homepage config (full replace)
// @route   PUT /api/homepage
// @access  Private/Admin
export const updateHomePage = expressAsyncHandler(async (req, res, next) => {
    const HomePageModel = getLocalHomePageModel();
    if (!HomePageModel) return next(new ErrorResponse("HomePage model not found", 500));

    const { sections } = req.body;

    if (!sections || !Array.isArray(sections)) {
        return next(new ErrorResponse("sections array is required", 400));
    }

    if (sections.some(section => section?.type === "products_grid" && section.config?.collectionId && !isCollectionId(section.config.collectionId))) {
        throw new ErrorResponse("Choose a valid product collection", 400);
    }

    // Clean up invalid or temporary IDs from sections
    const cleanedSections = sections.map(section => {
        const cleaned = { ...section };
        if (cleaned.type === "featured_product") {
            cleaned.config = featuredProductConfig(cleaned.config);
        }
        // Mongoose ObjectIds are exactly 24 character hex strings.
        // If it's a temporary ID, or anything else, remove it so Mongoose generates a new one.
        if (cleaned._id && !/^[a-fA-F0-9]{24}$/.test(String(cleaned._id))) {
            delete cleaned._id;
        }
        return cleaned;
    });

    // Upsert — create if not exists, update if exists
    const doc = await HomePageModel.findOneAndUpdate(
        {},
        { sections: cleanedSections },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(200).json({
        success: true,
        sections: doc.sections,
    });
});

// @desc    Reset homepage to defaults
// @route   DELETE /api/homepage
// @access  Private/Admin
export const resetHomePage = expressAsyncHandler(async (req, res, next) => {
    const HomePageModel = getLocalHomePageModel();
    if (!HomePageModel) return next(new ErrorResponse("HomePage model not found", 500));

    await HomePageModel.deleteMany({});

    res.status(200).json({
        success: true,
        sections: DEFAULT_SECTIONS,
        message: "HomePage reset to defaults",
    });
});
