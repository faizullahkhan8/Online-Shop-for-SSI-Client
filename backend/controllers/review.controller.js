import expressAsyncHandler from "express-async-handler";
import { getLocalOrderModel, getLocalProductModel, getLocalReviewModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { listPage } from "../utils/listPage.js";
import { Types } from "mongoose";

const publicReviewFields = ["_id", "name", "rating", "comment", "createdAt", "verifiedPurchase"];

function validateProductId(id) {
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
        throw new ErrorResponse("Invalid product ID", 400);
    }
}

function findDeliveredPurchase(userId, productId) {
    return getLocalOrderModel().exists({
        userId,
        status: "delivered",
        items: { $elemMatch: { product: productId, status: { $ne: "cancelled" } } },
    });
}

export const getReviewEligibility = expressAsyncHandler(async (req, res) => {
    const { productId } = req.params;
    validateProductId(productId);
    const Review = getLocalReviewModel();
    const [existing, purchase] = await Promise.all([
        Review.exists({ user: req.user._id, product: productId }),
        findDeliveredPurchase(req.user._id, productId),
    ]);
    res.set("Cache-Control", "no-store").json({
        status: existing ? "already_reviewed" : purchase ? "eligible" : "purchase_required",
    });
});

export const addReview = expressAsyncHandler(async (req, res) => {
    const { rating, comment, productId } = req.body || {};
    validateProductId(productId);
    const stars = typeof rating === "string" && /^[1-5]$/.test(rating.trim()) ? Number(rating) : rating;
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
        throw new ErrorResponse("Select a whole-star rating from 1 to 5.", 400);
    }
    if (typeof comment !== "string" || !comment.trim() || comment.trim().length > 1000) {
        throw new ErrorResponse("Enter a review of 1 to 1,000 characters.", 400);
    }

    const Product = getLocalProductModel();
    const Review = getLocalReviewModel();
    await Review.init();
    let review;
    try {
        review = await Review.db.transaction(async session => {
            const product = await Product.findOne({ _id: productId, isArchived: { $ne: true } }).select("_id").session(session);
            if (!product) throw new ErrorResponse("Product not found", 404);

            if (await Review.exists({ user: req.user._id, product: productId }).session(session)) {
                throw new ErrorResponse("You already reviewed this product.", 400);
            }
            if (!(await findDeliveredPurchase(req.user._id, product._id).session(session))) {
                throw new ErrorResponse("You can review this product after it has been delivered to you.", 403);
            }

            const review = new Review({
                user: req.user._id, product: product._id, name: req.user.name,
                rating: stars, comment: comment.trim(), verifiedPurchase: true,
            });
            await review.save({ session });
            const [summary] = await Review.aggregate([
                { $match: { product: product._id } },
                { $group: { _id: null, rating: { $avg: "$rating" }, numReviews: { $sum: 1 } } },
            ]).session(session);
            await Product.updateOne({ _id: product._id }, {
                $set: { rating: summary.rating, numReviews: summary.numReviews },
            }, { session, timestamps: false });
            return Object.fromEntries(publicReviewFields.map(field => [field, review[field]]));
        });
    } catch (error) {
        if (error.code === 11000) throw new ErrorResponse("You already reviewed this product.", 400);
        throw error;
    }

    res.status(201).json({ success: true, message: "Review added", review });
});

export const getProductReviews = expressAsyncHandler(async (req, res) => {
    const { productId } = req.params;
    validateProductId(productId);
    const { rating } = req.query;
    if (rating !== undefined && !["1", "2", "3", "4", "5"].includes(rating)) {
        throw new ErrorResponse("Use a rating from 1 to 5.", 400);
    }
    listPage(req.query, 0);
    const Review = getLocalReviewModel();
    const product = new Types.ObjectId(productId);
    const grouped = await Review.aggregate([
        { $match: { product } },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]);
    const ratingCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let reviewCount = 0, ratedCount = 0, sum = 0;
    for (const { _id: stars, count } of grouped) {
        reviewCount += count;
        if (!Number.isFinite(stars) || stars < 1 || stars > 5) continue;
        ratedCount += count;
        sum += stars * count;
        ratingCounts[Math.round(stars)] += count;
    }
    const pagination = listPage(req.query, rating ? ratingCounts[rating] : reviewCount);
    const filter = rating
        ? { product, rating: { $gte: Math.max(1, Number(rating) - 0.5), $lt: Number(rating) + 0.5, $lte: 5 } }
        : { product };
    const reviews = await Review.find(filter).select(publicReviewFields.join(" "))
        .sort({ createdAt: -1, _id: -1 }).skip((pagination.page - 1) * pagination.limit)
        .limit(pagination.limit).lean();
    res.json({ success: true, reviews, pagination, summary: { reviewCount, ratedCount, ratingCounts, averageRating: ratedCount ? sum / ratedCount : null } });
});
