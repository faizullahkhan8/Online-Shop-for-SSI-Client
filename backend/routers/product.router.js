import { validateProductInput } from "../middlewares/productInput.js";
import { Router } from "express";
import {
    handleOptionalBackgroundRemoval,
    upload,
    imagekitUpload,
} from "../middlewares/multer.middleware.js";
import {
    createProduct,
    adjustProductStock,
    restoreProduct,
    updateProduct,
    deleteProduct,
    getAdminProducts,
    getStorefrontProducts,
    getProductById,
    getCatalogSeoLinks,
    getProductRecommendations,
    getProductForEdit,
} from "../controllers/product.controller.js";
import { authorize, isAuth } from "../middlewares/auth.middleware.js";
import { getAllProducts } from "../controllers/product.controller.js";
import { inventoryRoles } from "../utils/staffRoles.js";
import asyncHandler from "express-async-handler";
import { listDrafts, publishDraft, readDraft, saveDraft, uploadDraftImage } from "../services/productDraft.js";

const router = Router();
const admin = authorize(["admin"]);

router.get("/drafts", isAuth, admin, asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store").json({ drafts: await listDrafts(req.user) });
}));
router.get("/drafts/:id", isAuth, admin, asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store").json({ draft: await readDraft(req.params.id, req.user) });
}));
router.put("/drafts/:id", isAuth, admin, asyncHandler(async (req, res) => {
    res.json({ draft: await saveDraft(req.params.id, req.user, req.body?.data, req.body?.revision) });
}));
router.put("/drafts/:id/images/:assetId", isAuth, admin, upload.single("image"), asyncHandler(async (req, res) => {
    res.json(await uploadDraftImage(req.params.id, req.params.assetId, req.user, req.file));
}));
router.post("/drafts/:id/publish", isAuth, admin, asyncHandler(async (req, res) => {
    res.json({ productId: await publishDraft(req.params.id, req.user, req.body?.revision) });
}));

router.post(
    "/create",
    isAuth,
    authorize(["admin"]),
    upload.array("images", 5),
    validateProductInput,
    handleOptionalBackgroundRemoval,
    imagekitUpload,
    createProduct,
);
router.patch(
    "/update/:id",
    isAuth,
    authorize(["admin"]),
    upload.array("images", 5),
    validateProductInput,
    handleOptionalBackgroundRemoval,
    imagekitUpload,
    updateProduct,
);
router.post("/:id/stock-adjustments", isAuth, authorize(inventoryRoles), adjustProductStock);
router.post("/:id/restore", isAuth, authorize("admin"), restoreProduct);
router.get("/archived", isAuth, authorize("admin"), (req, res, next) => { req.archivedCatalog = true; next(); }, getAllProducts);
router.get("/all", (req, res, next) => req.query.view === "order-picker" ? next() : next("route"),
    isAuth, authorize("admin"), getAllProducts);
router.get("/all", getAllProducts);
router.get("/storefront", getStorefrontProducts);
router.delete("/delete/:id", isAuth, authorize(["admin"]), deleteProduct);
router.get("/admin", isAuth, authorize(inventoryRoles), getAdminProducts);
router.get("/admin/prescription-review", isAuth, authorize("admin"), (req, res, next) => { req.reviewPrescriptions = true; next(); }, getAllProducts);
router.get("/admin/:id/edit", isAuth, authorize(inventoryRoles), getProductForEdit);
router.get("/seo-links", getCatalogSeoLinks);
router.get("/get/:id", getProductById);
router.get("/:id/recommendations", getProductRecommendations);

export default router;
