import express from "express";
import { addReview, getProductReviews, getReviewEligibility } from "../controllers/review.controller.js";
import { isAuth } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/:productId", getProductReviews);
router.get("/:productId/eligibility", isAuth, getReviewEligibility);
router.post("/", isAuth, addReview);

export default router;
