import express from "express";
import {
    registerUser,
    loginUser,
    logoutUser,
    getUser,
    updateUser,
    getAccessToken,
    getWishlist,
    addToWishlist,
    removeFromWishlist,
    getAllUsers,
    addUserFromAdmin,
    changeAccountRole,
    verifyPhone,
    resendOTP,
} from "../controllers/user.controller.js";
import { isAuth, authorize, authorizeUserAccess } from "../middlewares/auth.middleware.js";
import { upload, imagekitUploadTo } from "../middlewares/multer.middleware.js";
import { authLimit } from "../middlewares/securityLimits.js";
import { requirePasswordRecovery, limitRecoveryRequest, requestRecovery, verifyRecovery, resetPassword } from "../controllers/passwordRecovery.controller.js";
import { profileEmailStatus, sendProfileEmailCode, verifyProfileEmailCode } from "../controllers/profileEmail.controller.js";
import { promotionPreferences } from "../controllers/manualNotifications.controller.js";

const router = express.Router();

router.post("/register", authLimit("register", 5, 3600000, 20), registerUser);
router.post("/verify-phone", authLimit("verify", 10, 600000), verifyPhone);
router.post("/resend-otp", authLimit("resend", 5, 3600000, 30), resendOTP);
router.post("/login", authLimit("login", 10, 900000), loginUser);
router.post("/password-recovery/request", requirePasswordRecovery, limitRecoveryRequest, requestRecovery);
router.post("/password-recovery/verify", authLimit("password-recovery-verify", 10, 600000), verifyRecovery);
router.post("/password-recovery/reset", authLimit("password-recovery-reset", 10, 600000), resetPassword);
router.post("/logout", isAuth, logoutUser);
router.get("/profile-email", isAuth, profileEmailStatus);
router.post("/profile-email/send", isAuth, authLimit("profile-email-send", 5, 3600000), sendProfileEmailCode);
router.post("/profile-email/verify", isAuth, authLimit("profile-email-verify", 10, 600000), verifyProfileEmailCode);
router.get("/promotion-preferences", isAuth, promotionPreferences);
router.put("/promotion-preferences", isAuth, promotionPreferences);
router.get("/get/:id", isAuth, authorizeUserAccess, getUser);
router.put(
    "/update/:id",
    isAuth,
    authorizeUserAccess,
    upload.single("avatar"),
    imagekitUploadTo("/avatars"),
    updateUser,
);
router.get("/getAccessToken", getAccessToken);

// Admin: get all users
router.get("/all", isAuth, authorize(["admin"]), getAllUsers);
router.post("/add", isAuth, authorize(["admin"]), addUserFromAdmin);
router.patch("/:id/role", isAuth, authorize("admin"), changeAccountRole);

// Wishlist routes
router.get("/wishlist", isAuth, getWishlist);
router.post("/wishlist/add", isAuth, addToWishlist);
router.delete("/wishlist/remove/:productId", isAuth, removeFromWishlist);

export default router;
