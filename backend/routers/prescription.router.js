import express from "express";
import { isAuth, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { upload, imagekitUpload } from "../middlewares/multer.middleware.js";
import {
    getCheckoutPrescriptionStatus,
    uploadCheckoutPrescription,
    getCheckoutPrescriptionImage,
    uploadPrescription,
    validatePrescriptionLocation,
    getAllPrescriptions,
    getPrescriptionDetail,
    getUserPrescriptions,
    updatePrescriptionStatus,
    deletePrescription,
    getUnreadPrescriptionsCount,
    markPrescriptionViewed
} from "../controllers/prescription.controller.js";

const router = express.Router();

router
    .route("/")
    .post(optionalAuth, upload.single("image"), validatePrescriptionLocation, imagekitUpload, uploadPrescription)
    .get(isAuth, authorize("admin"), getAllPrescriptions);

router.post("/checkout/status", isAuth, getCheckoutPrescriptionStatus);
router.post("/checkout", isAuth, upload.single("image"), uploadCheckoutPrescription);
router.get("/:id/checkout-image", isAuth, authorize("admin"), getCheckoutPrescriptionImage);

router.route("/my").get(isAuth, getUserPrescriptions);

router.get("/unread-count", isAuth, authorize("admin"), getUnreadPrescriptionsCount);

router
    .route("/:id/status")
    .put(isAuth, authorize("admin"), updatePrescriptionStatus);

router.put("/:id/mark-viewed", isAuth, authorize("admin"), markPrescriptionViewed);

router
    .route("/:id")
    .get(isAuth, getPrescriptionDetail)
    .delete(isAuth, authorize("admin"), deletePrescription);

export default router;
