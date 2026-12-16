import { readView } from "../utils/readRepresentation.js";
import expressAsyncHandler from "express-async-handler";
import { getLocalPromotionModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";

export const addPromotion = expressAsyncHandler(async (req, res, next) => {
    const PromotionModel = getLocalPromotionModel();
    if (!PromotionModel)
        return next(new ErrorResponse("Promotion model not found", 500));

    const {
        title,
        type,
        discountType,
        discountValue,
        startTime,
        endTime,
        products,
    } = req.body;

    if (
        !title ||
        !type ||
        !discountType ||
        !discountValue ||
        !startTime ||
        !endTime
    ) {
        return next(new ErrorResponse("All fields are required", 400));
    }

    // Basic validation: end time must be after start time and in the future
    if (new Date(endTime) <= new Date(startTime)) {
        return next(
            new ErrorResponse("End time must be after start time", 400),
        );
    }

    if (new Date(endTime) <= new Date()) {
        return next(new ErrorResponse("End time must be in the future", 400));
    }

    // Determine initial status
    let status = "SCHEDULED";
    const now = new Date();
    if (now >= new Date(startTime) && now <= new Date(endTime)) {
        status = "ACTIVE";
    }

    const promotion = await PromotionModel.create({
        title,
        type,
        discountType,
        discountValue,
        startTime,
        endTime,
        products,
        status,
    });

    res.status(201).json({
        success: true,
        message: "Promotion created successfully",
        promotion,
    });
});

export const getActiveDeals = expressAsyncHandler(async (req, res, next) => {
    const PromotionModel = getLocalPromotionModel();
    if (!PromotionModel)
        return next(new ErrorResponse("Promotion model not found", 500));

    const now = new Date();
    const activePromotions = await PromotionModel.find({
        startTime: { $lte: now },
        endTime: { $gte: now },
        status: "ACTIVE",
    })
        .sort({ order: 1 })
        .populate("products", readView(req.query, ["summary"]) ? "name slug price minPrice maxPrice image stock hasVariants variants.price variants.active" : undefined);

    res.status(200).json({
        success: true,
        count: activePromotions.length,
        data: activePromotions,
    });
});

export const getAllPromotions = expressAsyncHandler(
    async (req, res, next) => {
        const PromotionModel = getLocalPromotionModel();
        if (!PromotionModel)
            return next(new ErrorResponse("Promotion model not found", 500));

        const now = new Date();

        // Dynamically update expired promotions
        await PromotionModel.updateMany(
            { endTime: { $lt: now }, status: { $ne: "EXPIRED" } },
            { $set: { status: "EXPIRED" } }
        );

        // Dynamically activate scheduled promotions
        await PromotionModel.updateMany(
            { startTime: { $lte: now }, endTime: { $gt: now }, status: "SCHEDULED" },
            { $set: { status: "ACTIVE" } }
        );

        if (readView(req.query, ["summary"])) {
            const promotions = await PromotionModel.find().select("title type discountType discountValue startTime endTime status order products")
                .sort({ order: 1, createdAt: -1 }).lean();
            return res.json({ success: true, promotions: promotions.map(({ products, ...promotion }) => ({
                ...promotion, productCount: products?.length || 0,
            })) });
        }
        const promotions = await PromotionModel.find()
            .sort({ order: 1 })
            .populate("products");

        res.status(200).json({
            success: true,
            count: promotions.length,
            promotions,
        });
    },
);

export const getPromotionById = expressAsyncHandler(async (req, res, next) => {
    const PromotionModel = getLocalPromotionModel();
    if (!PromotionModel)
        return next(new ErrorResponse("Promotion model not found", 500));

    const { id } = req.params;
    const promotion = await PromotionModel.findById(id).populate("products");

    if (!promotion) {
        return next(new ErrorResponse("Promotion not found", 404));
    }

    res.status(200).json({
        success: true,
        promotion,
    });
});

export const updatePromotion = expressAsyncHandler(async (req, res, next) => {
    const PromotionModel = getLocalPromotionModel();
    if (!PromotionModel)
        return next(new ErrorResponse("Promotion model not found", 500));

    const { id } = req.params;
    let promotion = await PromotionModel.findById(id);

    if (!promotion) {
        return next(new ErrorResponse("Promotion not found", 404));
    }

    // Handle reordering specifically if passing multiple items
    // But for single update:
    promotion = await PromotionModel.findByIdAndUpdate(id, req.body, {
        new: true,
        runValidators: true,
    });

    res.status(200).json({
        success: true,
        promotion,
    });
});

export const deletePromotion = expressAsyncHandler(async (req, res, next) => {
    const PromotionModel = getLocalPromotionModel();
    if (!PromotionModel)
        return next(new ErrorResponse("Promotion model not found", 500));

    const { id } = req.params;
    const promotion = await PromotionModel.findById(id);

    if (!promotion) {
        return next(new ErrorResponse("Promotion not found", 404));
    }

    await promotion.deleteOne();

    res.status(200).json({
        success: true,
        message: "Promotion deleted successfully",
    });
});
