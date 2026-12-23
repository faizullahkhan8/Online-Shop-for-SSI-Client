import express from "express";
import { prescriptionRoles } from "../utils/staffRoles.js";
import { isAuth, authorize, optionalAuth } from "../middlewares/auth.middleware.js";
import { upload, uploadPrivatePrescription } from "../middlewares/multer.middleware.js";
import {
    uploadPrescription,
    validatePrescriptionLocation,
    getAllPrescriptions,
    getPrescriptionDetail,
    getUserPrescriptions,
    updatePrescriptionStatus,
    deletePrescription,
    getUnreadPrescriptionsCount,
    markPrescriptionViewed,
    getCheckoutPrescriptionStatus,
    uploadCheckoutPrescription,
    getCheckoutPrescriptionImage,
    getPrescriptionImage,
} from "../controllers/prescription.controller.js";

const router = express.Router();

router
    .route("/")
    .post(optionalAuth, upload.single("image"), validatePrescriptionLocation, uploadPrivatePrescription, uploadPrescription)
    .get(isAuth, authorize(prescriptionRoles), getAllPrescriptions);


router.route("/my").get(isAuth, getUserPrescriptions);
router.post("/checkout/status", isAuth, getCheckoutPrescriptionStatus);
router.post("/checkout", isAuth, upload.single("image"), uploadCheckoutPrescription);
router.get("/:id/checkout-image", isAuth, authorize(prescriptionRoles), getCheckoutPrescriptionImage);
router.get("/:id/document", isAuth, authorize(prescriptionRoles), getPrescriptionImage);

router.get("/unread-count", isAuth, authorize(prescriptionRoles), getUnreadPrescriptionsCount);

router
    .route("/:id/status")
    .put(isAuth, authorize(prescriptionRoles), updatePrescriptionStatus);

router.put("/:id/mark-viewed", isAuth, authorize(prescriptionRoles), markPrescriptionViewed);

router
    .route("/:id")
    .get(isAuth, getPrescriptionDetail)
    .delete(isAuth, authorize("admin"), deletePrescription);

export default router;
