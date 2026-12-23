import { Types } from "mongoose";
import { getLocalProductModel, getLocalProductCollectionModel, getLocalCategoryModel, getLocalPromotionModel, getLocalReviewModel, getLocalVendorModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { readView } from "../utils/readRepresentation.js";
import { catalogRelevance } from "./catalogRelevance.js";
import { getCollectionBySlug, isCollectionId } from "./productCollections.js";

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sorts = { newest: { createdAt: -1, _id: -1 }, featured: { isFeatured: -1, createdAt: -1, _id: -1 }, relevance: { _relevance: -1, sold: -1, _id: -1 }, name_asc: { _sortName: 1, _id: 1 }, price_asc: { effectivePrice: 1, _id: 1 }, price_desc: { effectivePrice: -1, _id: 1 }, bestselling: { sold: -1, _id: -1 }, rating: { averageRating: -1, reviewCount: -1, _id: -1 } };
const scalar = (value, name, fallback = "") => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || value.length > 250) throw new ErrorResponse(`Invalid ${name}`, 400);
    return value.trim();
};
const list = (value, name) => {
    if (value === undefined) return [];
    const values = Array.isArray(value) ? value : [value];
    if (values.length > 30) throw new ErrorResponse(`Too many ${name} values`, 400);
    return [...new Set(values.map(v => scalar(v, name)).filter(Boolean))];
};
const amount = (value, name) => {
    if (value === undefined || value === "") return null;
    const text = scalar(value, name);
    const number = Number(text);
    if (!text || !Number.isFinite(number) || number < 0 || number > 1e12) throw new ErrorResponse(`Invalid ${name}`, 400);
    return number;
};
export function parseCatalogQuery(query) {
    const page = Number(scalar(query.page, "page", "1"));
    const limit = Number(scalar(query.limit, "limit", "9"));
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000 || !Number.isSafeInteger((page - 1) * limit)) throw new ErrorResponse("Page must be positive and limit must be between 1 and 1000", 400);
    const minPrice = amount(query.minPrice, "minimum price"), maxPrice = amount(query.maxPrice, "maximum price");
    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) throw new ErrorResponse("Minimum price cannot exceed maximum price", 400);
    const minRating = amount(query.minRating, "minimum rating");
    if (minRating !== null && minRating > 5) throw new ErrorResponse("Rating must be between 0 and 5", 400);
    const availability = scalar(query.availability, "availability");
    if (!["", "in_stock", "out_of_stock"].includes(availability)) throw new ErrorResponse("Invalid availability", 400);
    const search = scalar(query.search, "search");
    const sort = scalar(query.sort, "sort", search ? "relevance" : "newest");
    if (!Object.hasOwn(sorts, sort)) throw new ErrorResponse("Invalid product sorting", 400);
    const onSale = scalar(query.onSale, "offer filter", "false");
    if (!["true", "false"].includes(onSale)) throw new ErrorResponse("Invalid offer filter", 400);
    const vendors = list(query.vendor, "vendor");
    if (vendors.some(id => !/^[a-f0-9]{24}$/i.test(id))) throw new ErrorResponse("Invalid vendor ID", 400);
    return { page, limit, search, sort, minPrice, maxPrice, minRating, availability, onSale: onSale === "true", brands: list(query.brand, "brand"), vendors, categories: list(query.category, "category"), productType: scalar(query.productType, "product type"), facets: scalar(query.facets, "facets") === "true", exclude: scalar(query.excludeActivePromotions, "promotion exclusion") === "true", currentPromotionId: scalar(query.currentPromotionId, "promotion ID") };
}

const roundPrice = expression => ({ $divide: [{ $floor: { $add: [{ $multiply: [{ $add: [{ $max: [0, expression] }, Number.EPSILON] }, 100] }, 0.5] } }, 100] });
const promotedPrice = price => roundPrice({ $switch: { branches: [
    { case: { $eq: ["$_promotion.discountType", "PERCENTAGE"] }, then: { $subtract: [price, { $divide: [{ $multiply: [price, "$_promotion.discountValue"] }, 100] }] } },
    { case: { $eq: ["$_promotion.discountType", "FIXED_AMOUNT"] }, then: { $subtract: [price, "$_promotion.discountValue"] } },
], default: price } });
const aliases = { baby: ["baby", "baby care", "baby & mother care"], personal: ["personal", "personal care"], nutrition: ["nutrition", "nutrition & supplements", "vitamins and supplements"], beverages: ["beverages", "foods & beverages"], devices: ["devices", "devices & appliances"], otc: ["otc", "otc & health needs"] };
function categoryIds(tokens, categories) {
    const selected = new Set();
    for (const token of tokens) {
        const key = token.toLowerCase(), names = Object.hasOwn(aliases, key) ? aliases[key] : [key];
        categories.forEach(c => { if (String(c._id) === key || names.includes(c.name.toLowerCase())) selected.add(String(c._id)); });
    }
    let size;
    do { size = selected.size; categories.forEach(c => { if (selected.has(String(c.parentId))) selected.add(String(c._id)); }); } while (selected.size !== size);
    return [...selected].map(id => new Types.ObjectId(id));
}

function catalogSearchText(value) {
    const search = scalar(value, "search");
    if (/\p{Cc}/u.test(search)) throw new ErrorResponse("Invalid search text", 400);
    return search;
}

function adminProductSummary(search) {
    const variants = { $ifNull: ["$variants", []] };
    const prices = { $filter: {
        input: { $map: {
            input: { $filter: { input: variants, cond: { $ne: ["$$this.active", false] } } },
            in: { $convert: { input: "$$this.price", to: "double", onNull: null, onError: null } },
        } },
        cond: { $ne: ["$$this", null] },
    } };
    const photos = { $reduce: {
        input: { $ifNull: ["$images", []] },
        initialValue: ["$image"],
        in: { $concatArrays: ["$$value", ["$$this.url", "$$this.filePath"]] },
    } };
    const thumbnail = { $first: { $filter: {
        input: { $map: {
            input: photos,
            in: { $cond: [{ $eq: [{ $type: "$$this" }, "string"] }, { $trim: { input: "$$this" } }, ""] },
        } },
        cond: { $ne: ["$$this", ""] },
    } } };
    const matchedSku = search ? { $let: {
        vars: { match: { $first: { $filter: {
            input: variants,
            cond: { $regexMatch: {
                input: { $convert: { input: "$$this.sku", to: "string", onNull: "", onError: "" } },
                regex: "^" + escapeRegex(search) + "$",
                options: "i",
            } },
        } } } },
        in: { $ifNull: ["$$match.sku", "$sku"] },
    } } : "$sku";

    return {
        name: 1, sku: matchedSku, category: 1, stock: 1, lowStock: 1, image: thumbnail,
        priceRange: { $let: {
            vars: { prices },
            in: { min: { $ifNull: [{ $min: "$$prices" }, "$price"] }, max: { $ifNull: [{ $max: "$$prices" }, "$price"] } },
        } },
    };
}

export async function searchAdminProducts(query) {
    const page = Number(scalar(query.page, "page", "1"));
    const limit = Number(scalar(query.limit, "limit", "10"));
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger((page - 1) * limit)) {
        throw new ErrorResponse("Invalid product pagination", 400);
    }
    const search = catalogSearchText(query.search);
    const summary = scalar(query.summary, "summary", "false");
    const prescriptionReview = scalar(query.prescriptionReview, "prescription review filter", "0");
    if (!["true", "false"].includes(summary)) throw new ErrorResponse("Invalid summary option", 400);
    if (!["0", "1"].includes(prescriptionReview)) throw new ErrorResponse("Invalid prescription review filter", 400);
    const category = scalar(query.category, "category");
    const collection = scalar(query.collection, "collection");
    if (collection && !isCollectionId(collection)) throw new ErrorResponse("Invalid collection ID", 400);
    const archived = scalar(query.archived, "archived", "0");
    const stock = scalar(query.stock, "stock filter");
    const image = scalar(query.image, "image filter");
    if (category && !/^[a-f0-9]{24}$/i.test(category)) throw new ErrorResponse("Invalid category ID", 400);
    if (!["0", "1"].includes(archived)) throw new ErrorResponse("Invalid archive filter", 400);
    if (!["", "in_stock", "low_stock", "out_of_stock"].includes(stock)) throw new ErrorResponse("Invalid stock filter", 400);
    if (!["", "with_image", "without_image"].includes(image)) throw new ErrorResponse("Invalid image filter", 400);

    const filters = [archived === "1" ? { isArchived: true } : { isArchived: { $ne: true } }];
    if (collection) {
        const selected = await getLocalProductCollectionModel().findById(collection).select("productIds").lean();
        filters.push({ _id: { $in: selected?.productIds || [] } });
    }
    if (prescriptionReview === "1" && archived === "0") filters.push({ requiresPrescription: null });
    if (category) {
        const categories = await getLocalCategoryModel().find({}).select("name parentId").lean();
        filters.push({ category: { $in: categoryIds([category], categories) } });
    }
    if (stock === "in_stock") filters.push({ stock: { $gt: 0 } });
    if (stock === "out_of_stock") filters.push({ $or: [{ stock: null }, { stock: { $lte: 0 } }] });
    if (stock === "low_stock") {
        const threshold = { $cond: [
            { $and: [{ $isNumber: "$lowStock" }, { $gte: ["$lowStock", 0] }] }, "$lowStock", 5,
        ] };
        filters.push({ stock: { $gt: 0 }, $expr: { $lte: ["$stock", threshold] } });
    }
    if (image) {
        const nonempty = { $type: "string", $regex: "\\S" };
        const sources = [{ image: nonempty }, { "images.url": nonempty }, { "images.filePath": nonempty }];
        filters.push(image === "with_image" ? { $or: sources } : { $nor: sources });
    }

    const Product = getLocalProductModel();
    const [result] = await Product.aggregate([
        { $match: { $and: filters } },
        ...(search ? [
            { $set: { _relevance: catalogRelevance(search, escapeRegex, { includeInactiveVariants: true }) } },
            { $match: { _relevance: { $gt: 0 } } },
        ] : []),
        { $project: {
            name: 1, sku: 1, category: 1, price: 1, "variants.price": 1, "variants.active": 1, "variants.sku": 1,
            stock: 1, lowStock: 1, image: 1, "images.url": 1, "images.filePath": 1, createdAt: 1, _relevance: 1,
        } },
        { $facet: {
            products: [
                { $sort: search ? { _relevance: -1, ...sorts.newest } : sorts.newest },
                { $skip: (page - 1) * limit },
                { $limit: limit },
                { $project: summary === "true" ? adminProductSummary(search) : {
                    name: 1, sku: 1, category: 1, price: 1, "variants.price": 1, "variants.active": 1,
                    stock: 1, lowStock: 1, image: 1, "images.url": 1, "images.filePath": 1, createdAt: 1,
                } },
            ],
            total: [{ $count: "count" }],
        } },
    ]).option({ maxTimeMS: 5000 });
    const totalProducts = result.total[0]?.count || 0;
    const products = await Product.populate(result.products, { path: "category", select: "name" });
    return { success: true, products, totalProducts, totalPages: Math.ceil(totalProducts / limit), currentPage: page };
}

export async function searchCatalog(query, { archived = false, storefront = false, productIds = null, preserveProductOrder = false, prescriptionRequired, exactCategoryId, reviewPrescriptions = false } = {}) {
    const f = parseCatalogQuery(query);
    const collection = storefront ? scalar(query.collection, "collection") : "";
    if (collection && productIds === null) {
        const selected = await getCollectionBySlug(collection, "discoverable", "productIds");
        productIds = (selected?.productIds || []).map(String);
    }
    const view = storefront ? null : readView(query, ["cards", "picker", "order-picker"]);
    const compact = storefront || view !== null;
    if (storefront && f.limit > 48) throw new ErrorResponse("Storefront page size cannot exceed 48", 400);
    if (storefront) catalogSearchText(f.search);
    const idsOnly = storefront && query.view === "ids";
    const suggestions = storefront && scalar(query.suggestions, "suggestions") === "true";
    const canPageEarly = suggestions && !f.facets && !f.categories.length && !f.brands.length && !f.vendors.length
        && f.minRating === null && f.minPrice === null && f.maxPrice === null && !f.availability && !f.onSale
        && ["relevance", "newest", "bestselling"].includes(f.sort);
    const Product = getLocalProductModel(), Promotion = getLocalPromotionModel(), Review = getLocalReviewModel(), Vendor = getLocalVendorModel();
    const categories = f.facets || f.categories.length
        ? await getLocalCategoryModel().find({}).select("name parentId isActive").lean()
        : [];
    const base = archived ? { isArchived: true } : { isArchived: { $ne: true } };
    if (reviewPrescriptions) base.requiresPrescription = null;
    if (f.productType) base.productType = f.productType;
    if (typeof prescriptionRequired === "boolean") base.requiresPrescription = prescriptionRequired;
    if (exactCategoryId) base.category = new Types.ObjectId(exactCategoryId);
    if (productIds !== null) base._id = { $in: productIds.map(id => new Types.ObjectId(id)) };
    const categoryMatch = f.categories.length ? { $in: categoryIds(f.categories, categories) } : null;
    if (categoryMatch && !f.facets) base.category = categoryMatch;
    const regex = escapeRegex(f.search);
    if (regex && !storefront) base.$or = ["name", "brand", "sku", "variants.sku"].map(field => ({ [field]: { $regex: regex, $options: "i" } }));
    if (f.exclude && !storefront) {
        const filter = { status: { $in: ["ACTIVE", "SCHEDULED"] } };
        if (f.currentPromotionId) {
            if (!/^[a-f0-9]{24}$/i.test(f.currentPromotionId)) throw new ErrorResponse("Invalid promotion ID", 400);
            filter._id = { $ne: new Types.ObjectId(f.currentPromotionId) };
        }
        const excluded = await Promotion.find(filter).select("products").lean();
        base._id = { $nin: excluded.flatMap(p => p.products) };
    }
    const now = new Date();
    const rankedSearch = storefront && f.search;
    const candidates = [
        { $match: base },
        ...(rankedSearch ? [
            { $set: { _relevance: catalogRelevance(f.search, escapeRegex) } },
            { $match: { _relevance: { $gt: 0 } } },
        ] : []),
    ];
    const pricing = [
        { $lookup: { from: Promotion.collection.name, let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $and: [{ $in: ["$$id", "$products"] }, { $in: ["$status", ["ACTIVE", "SCHEDULED"]] }, { $lte: ["$startTime", now] }, { $gte: ["$endTime", now] }] } } }, { $sort: { _id: 1 } }, { $limit: 1 }], as: "_promotions" } },
        ...(!canPageEarly ? [{ $lookup: { from: Review.collection.name, let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $eq: ["$product", "$$id"] } } }, { $group: { _id: null, averageRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } }], as: "_reviews" } }] : []),
        { $set: { _promotion: { $arrayElemAt: ["$_promotions", 0] }, _active: { $filter: { input: { $ifNull: ["$variants", []] }, as: "v", cond: { $ne: ["$$v.active", false] } } }, averageRating: { $ifNull: [{ $arrayElemAt: ["$_reviews.averageRating", 0] }, 0] }, reviewCount: { $ifNull: [{ $arrayElemAt: ["$_reviews.reviewCount", 0] }, 0] } } },
        { $set: { _shared: { $and: [{ $eq: [{ $sum: "$_active.stock" }, 0] }, { $gt: ["$stock", 0] }] } } },
        { $set: { _offers: { $cond: [{ $gt: [{ $size: "$_active" }, 0] }, { $map: { input: "$_active", as: "v", in: { price: promotedPrice("$$v.price"), regularPrice: roundPrice("$$v.price"), stock: { $cond: ["$_shared", "$stock", { $min: ["$$v.stock", "$stock"] }] } } } }, [{ price: promotedPrice("$price"), regularPrice: roundPrice("$price"), stock: { $cond: [{ $gt: [{ $size: { $ifNull: ["$variants", []] } }, 0] }, 0, "$stock"] } }]] } } },
        { $set: { regularPrice: { $min: "$_offers.regularPrice" }, effectivePrice: { $min: "$_offers.price" }, effectiveMaxPrice: { $max: "$_offers.price" }, availableStock: { $max: "$_offers.stock" }, promotion: { $cond: [{ $gt: [{ $size: "$_promotions" }, 0] }, { id: "$_promotion._id", title: "$_promotion.title", type: "$_promotion.type", discountType: "$_promotion.discountType", discountValue: "$_promotion.discountValue" }, null] }, _relevance: rankedSearch ? "$_relevance" : regex ? { $add: [{ $cond: [{ $regexMatch: { input: "$name", regex: `^${regex}$`, options: "i" } }, 8, 0] }, { $cond: [{ $regexMatch: { input: "$name", regex: `^${regex}`, options: "i" } }, 4, 0] }, { $cond: [{ $regexMatch: { input: { $ifNull: ["$brand", ""] }, regex, options: "i" } }, 2, 0] }] } : 0 } },
    ];
    const filters = {};
    if (categoryMatch && f.facets) filters.category = { category: categoryMatch };
    if (f.brands.length) filters.brand = { brand: { $in: f.brands } };
    if (f.vendors.length) filters.vendor = { vendor: { $in: f.vendors.map(id => new Types.ObjectId(id)) } };
    if (f.minRating !== null) filters.rating = { averageRating: { $gte: f.minRating } };
    const offerConditions = [];
    if (f.minPrice !== null) offerConditions.push({ $gte: ["$$offer.price", f.minPrice] });
    if (f.maxPrice !== null) offerConditions.push({ $lte: ["$$offer.price", f.maxPrice] });
    if (f.availability === "in_stock") offerConditions.push({ $gt: ["$$offer.stock", 0] });
    if (f.onSale) offerConditions.push({ $lt: ["$$offer.price", "$$offer.regularPrice"] });
    if (offerConditions.length) filters.offers = { $expr: { $anyElementTrue: [{ $map: { input: "$_offers", as: "offer", in: { $and: offerConditions } } }] } };
    if (f.availability === "out_of_stock") filters.availability = { availableStock: { $lte: 0 } };
    const match = omit => ({ $match: { $and: [{}, ...Object.entries(filters).filter(([key]) => key !== omit).map(([, value]) => value)] } });
    const page = [
        ...(preserveProductOrder ? [{ $set: { _collectionPosition: { $indexOfArray: [base._id.$in, "$_id"] } } }] : []),
        ...(!preserveProductOrder && f.sort === "name_asc" ? [{ $set: { _sortName: { $toLower: "$name" } } }] : []),
        { $sort: preserveProductOrder ? { _collectionPosition: 1 } : sorts[f.sort] },
        { $skip: (f.page - 1) * f.limit }, { $limit: f.limit },
    ];
    // Category rails need the ranked IDs only. Skip offer/review joins when neither
    // the filters nor the sorting depend on those calculated fields.
    const canPageIdsDirectly = idsOnly && !f.facets && !f.brands.length && !f.vendors.length
        && f.minRating === null && f.minPrice === null && f.maxPrice === null && !f.availability && !f.onSale
        && ["newest", "bestselling", "featured"].includes(f.sort);
    if (canPageIdsDirectly) {
        const [result] = await Product.aggregate([...candidates, { $facet: {
            products: [...page, { $project: { _id: 1 } }],
            total: [{ $count: "count" }],
        } }]).option({ maxTimeMS: 4000 });
        const totalProducts = result.total[0]?.count || 0;
        return { success: true, productIds: result.products.map(product => String(product._id)),
            totalProducts, totalPages: Math.ceil(totalProducts / f.limit), currentPage: f.page };
    }
    const thumbnail = { $cond: [
        { $ne: [{ $ifNull: ["$image", ""] }, ""] }, "$image",
        { $ifNull: [{ $arrayElemAt: ["$images.url", 0] }, { $arrayElemAt: ["$images.filePath", 0] }] },
    ] };
    const projection = idsOnly ? { $project: { _id: 1 } }
        : view === "picker" ? { $project: { name: 1, price: 1, image: thumbnail } }
        : view === "order-picker" ? { $project: {
            name: 1, price: 1, stock: 1, requiresPrescription: 1, image: thumbnail,
            variants: { $map: { input: "$_active", in: {
                _id: "$$this._id", name: "$$this.name", price: "$$this.price", stock: "$$this.stock",
            } } },
        } } : compact ? { $project: {
            name: 1, slug: 1, regularPrice: 1, effectivePrice: 1, effectiveMaxPrice: 1, requiresPrescription: 1,
            inStock: { $gt: ["$availableStock", 0] },
            ...(!suggestions ? {
                price: 1, averageRating: 1, reviewCount: 1, category: 1,
                hasOptions: { $gt: [{ $size: "$_active" }, 0] },
                stock: { $cond: [{ $eq: [{ $size: "$_active" }, 0] }, "$availableStock", "$$REMOVE"] },
            } : {}),
            ...(view === "cards" ? { createdAt: 1, sold: 1, isFeatured: 1 } : {}),
            image: thumbnail,
        } } : { $unset: ["_promotions", "_promotion", "_reviews", "_active", "_shared", "_offers", "_relevance", "_sortName", "legacySlugs"] };
    const groups = {
        products: canPageEarly ? [...page, ...pricing, projection] : [match(), ...page, projection],
        total: [match(), { $count: "count" }],
    };
    if (f.facets) {
        groups.brands = [match("brand"), { $match: { brand: { $type: "string", $nin: ["", null] } } }, { $group: { _id: "$brand", count: { $sum: 1 } } }, { $sort: { _id: 1 } }];
        groups.vendors = [match("vendor"), { $match: { vendor: { $type: "objectId" } } }, { $group: { _id: "$vendor", count: { $sum: 1 } } }, { $lookup: { from: Vendor.collection.name, localField: "_id", foreignField: "_id", as: "vendor" } }, { $unwind: "$vendor" }, { $project: { _id: 1, name: "$vendor.name", count: 1 } }, { $sort: { name: 1 } }];
        groups.categories = [match("category"), { $group: { _id: "$category", count: { $sum: 1 } } }];
        groups.priceRange = [match("offers"), { $unwind: "$_offers" }, { $group: { _id: null, min: { $min: "$_offers.price" }, max: { $max: "$_offers.price" } } }];
    }
    const aggregation = Product.aggregate([...candidates, ...(canPageEarly ? [] : pricing), { $facet: groups }]);
    if (compact) aggregation.option({ maxTimeMS: 4000 });
    const [result] = await aggregation;
    const totalProducts = result.total[0]?.count || 0;
    if (idsOnly) return { success: true, productIds: result.products.map(product => String(product._id)),
        totalProducts, totalPages: Math.ceil(totalProducts / f.limit), currentPage: f.page };
    const related = [{ path: "category", select: "name" }];
    if (!compact) related.push({ path: "vendor", select: "name image" });
    const products = suggestions || view === "picker" || view === "order-picker" ? result.products : await Product.populate(result.products, related);
    const response = { success: true, message: "Products fetched successfully", products: storefront ? products : products.map(p => ({ ...p, id: p._id })), totalProducts, totalPages: Math.ceil(totalProducts / f.limit), currentPage: f.page };
    if (f.facets) {
        if (f.vendors.length) {
            const selectedVendors = await Vendor.find({ _id: { $in: f.vendors.map(id => new Types.ObjectId(id)) } }).select("name").lean();
            selectedVendors.forEach(v => { if (!result.vendors.some(option => String(option._id) === String(v._id))) result.vendors.push({ _id: v._id, name: v.name, count: 0 }); });
        }
        f.brands.forEach(brand => { if (!result.brands.some(option => option._id === brand)) result.brands.push({ _id: brand, count: 0 }); });
        const countMap = new Map(result.categories.map(c => [String(c._id), c.count]));
        response.facets = {
            brands: result.brands.map(b => ({ value: b._id, label: b._id, count: b.count })),
            vendors: result.vendors.map(v => ({ value: String(v._id), label: v.name, count: v.count })),
            categories: categories.filter(c => c.isActive !== false).map(c => {
                const ids = categoryIds([String(c._id)], categories);
                return { value: String(c._id), label: c.name, parentId: c.parentId ? String(c.parentId) : null, count: ids.reduce((sum, id) => sum + (countMap.get(String(id)) || 0), 0) };
            }).sort((a, b) => a.label.localeCompare(b.label)),
            priceRange: result.priceRange[0] ? { min: result.priceRange[0].min, max: result.priceRange[0].max } : null,
        };
    }
    return response;
}
