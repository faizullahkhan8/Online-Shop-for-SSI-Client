import express from "express";
import asyncHandler from "express-async-handler";
import { isAuth, authorize } from "../middlewares/auth.middleware.js";
import { upload, imagekitUploadTo } from "../middlewares/multer.middleware.js";
import { getLocalProductCollectionModel, getLocalProductModel } from "../config/localDb.js";
import { searchCatalog } from "../services/catalogSearch.js";
import {
    activeCollectionRails, collectionCategories, collectionFields, collectionNotFound, collectionSlug,
    getCollectionBySlug, isCollectionId, isCollectionSlug,
} from "../services/productCollections.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { readView } from "../utils/readRepresentation.js";

const router = express.Router();
const published = { $in: ["link", "discoverable"] };
const admin = [isAuth, authorize("admin")];
const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
router.use(noStore);

function readText(value, field, max, required = false) {
    if (value === undefined && !required) return "";
    if (typeof value !== "string" || value.length > max || (required && !value.trim())) {
        throw new ErrorResponse(`Enter a valid ${field}`, 400);
    }
    return value.trim();
}

async function readCollection(body, previous) {
    const title = readText(body?.title, "title", 120, true);
    const description = readText(body.description, "description", 600);
    const curator = readText(body.curator, "doctor or clinic label", 120);
    const coverImage = readText(body.coverImage, "cover image", 1000);
    const visibility = body.visibility;
    if (coverImage) {
        let url;
        try { url = new URL(coverImage); } catch { throw new ErrorResponse("Invalid cover image URL", 400); }
        if (url.protocol !== "https:" || url.username || url.password) throw new ErrorResponse("Use an HTTPS cover image URL", 400);
    }
    if (!["draft", "link", "discoverable"].includes(visibility)) throw new ErrorResponse("Choose a collection visibility", 400);
    if (!Array.isArray(body.productIds) || body.productIds.length > 500 || !body.productIds.every(isCollectionId)) {
        throw new ErrorResponse("Select up to 500 valid products", 400);
    }
    const productIds = body.productIds.map(id => id.toLowerCase());
    if (new Set(productIds).size !== productIds.length) throw new ErrorResponse("Each product can be selected once per collection", 400);

    const known = new Set((previous?.productIds || []).map(String));
    const products = productIds.length ? await getLocalProductModel().find({ _id: { $in: productIds } }).select("_id isArchived").lean() : [];
    const available = new Set(products.filter(product => product.isArchived !== true).map(product => String(product._id)));
    if (productIds.some(id => !available.has(id) && !known.has(id))) throw new ErrorResponse("A selected product is unavailable. Refresh the picker and try again.", 400);
    if (visibility !== "draft" && !available.size) throw new ErrorResponse("Select at least one available product before publishing", 400);
    return { title, description, curator, coverImage, visibility, productIds };
}

async function editorResponse(collection) {
    const products = collection.productIds.length ? await getLocalProductModel()
        .find({ _id: { $in: collection.productIds } }).select("name sku image price isArchived").lean() : [];
    const byId = new Map(products.map(product => [String(product._id), product]));
    return {
        ...collection,
        products: collection.productIds.map(id => byId.get(String(id)) || { _id: id, name: "Unavailable product", isArchived: true }),
    };
}

router.get("/", asyncHandler(async (_req, res) => {
    const collections = await getLocalProductCollectionModel().find({ visibility: "discoverable" })
        .select("title slug").sort({ title: 1, _id: 1 }).lean();
    res.json({ success: true, collections });
}));

router.get("/admin", ...admin, asyncHandler(async (_req, res) => {
    const collections = await getLocalProductCollectionModel().aggregate([
        { $sort: { updatedAt: -1, _id: -1 } },
        { $project: { title: 1, slug: 1, visibility: 1, curator: 1, productCount: { $size: "$productIds" } } },
    ]);
    res.json({ success: true, collections });
}));

router.post("/admin/cover", ...admin, upload.single("image"), imagekitUploadTo("/collections"), (req, res) => {
    if (!req.image) throw new ErrorResponse("Choose a cover image", 400);
    res.json({ success: true, url: req.image.url });
});

router.post("/admin", ...admin, asyncHandler(async (req, res) => {
    const values = await readCollection(req.body);
    const slug = req.body.slug || collectionSlug(values.title);
    if (!isCollectionSlug(slug)) throw new ErrorResponse("Use a lowercase link name with letters, numbers and hyphens", 400);
    if (slug === "admin") throw new ErrorResponse("Choose a different collection link name", 400);
    try {
        const Model = getLocalProductCollectionModel();
        await Model.init();
        const collection = await Model.create({ ...values, slug });
        res.status(201).json({ success: true, collection: await editorResponse(collection.toObject()) });
    } catch (error) {
        if (error.code === 11000) throw new ErrorResponse("This collection link is already in use", 409);
        throw error;
    }
}));

router.get("/admin/:id", ...admin, asyncHandler(async (req, res) => {
    if (!isCollectionId(req.params.id)) throw collectionNotFound();
    const collection = await getLocalProductCollectionModel().findById(req.params.id).lean();
    if (!collection) throw collectionNotFound();
    res.json({ success: true, collection: await editorResponse(collection) });
}));

router.put("/admin/:id", ...admin, asyncHandler(async (req, res) => {
    if (!isCollectionId(req.params.id)) throw collectionNotFound();
    const Model = getLocalProductCollectionModel();
    const previous = await Model.findById(req.params.id).lean();
    if (!previous) throw collectionNotFound();
    const { revision } = req.body || {};
    if (!Number.isInteger(revision) || revision < 0) throw new ErrorResponse("Reload the collection before editing", 400);
    if (previous.__v !== revision) throw new ErrorResponse("This collection has changed. Reload the saved version before editing again.", 409);
    const values = await readCollection(req.body, previous);
    const collection = await Model.findOneAndUpdate({ _id: previous._id, __v: revision }, {
        $set: values, $inc: { __v: 1 },
    }, { returnDocument: "after", runValidators: true }).lean();
    if (!collection) throw new ErrorResponse("This collection has changed. Reload the saved version before editing again.", 409);
    res.json({ success: true, collection: await editorResponse(collection) });
}));

router.get("/rail/:id", asyncHandler(async (req, res) => {
    if (!isCollectionId(req.params.id)) throw collectionNotFound();
    const id = req.params.id.toLowerCase();
    const rail = (await activeCollectionRails([id])).get(id);
    if (!rail) throw collectionNotFound();
    res.json({ success: true, rail });
}));

router.get("/:slug", asyncHandler(async (req, res) => {
    const view = readView(req.query, ["summary"]);
    const collection = await getCollectionBySlug(req.params.slug, published, view === "summary" ? collectionFields : undefined);
    if (!collection) throw collectionNotFound();
    if (collection.visibility === "link") res.set("X-Robots-Tag", "noindex");
    const { productIds, ...details } = collection;
    const summary = Object.fromEntries(collectionFields.split(" ").map(field => [field, details[field]]));
    if (view === "summary") return res.json({ success: true, collection: summary });
    const { page, search, category, rx = "all", sort = "collection" } = req.query;
    if (category !== undefined && !isCollectionId(category)) throw new ErrorResponse("Invalid collection category", 400);
    if (!["all", "required", "not_required"].includes(rx)) throw new ErrorResponse("Invalid prescription filter", 400);
    if (!["collection", "name_asc", "price_asc", "price_desc"].includes(sort)) throw new ErrorResponse("Invalid collection sort", 400);

    const preserveProductOrder = sort === "collection";
    const [result, categories] = await Promise.all([
        searchCatalog({ page, search, limit: "12", sort: preserveProductOrder ? undefined : sort }, {
            storefront: true, productIds: productIds.map(String), preserveProductOrder,
            prescriptionRequired: rx === "all" ? undefined : rx === "required", exactCategoryId: category,
        }),
        collectionCategories(productIds),
    ]);
    res.json({ ...result, collection: summary, categories });
}));

export default router;
