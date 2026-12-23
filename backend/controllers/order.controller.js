import { readView, readPage, pagination } from "../utils/readRepresentation.js";
import { postFullPayment } from "../services/paymentPosting.js";
import { prepareBusinessRecords, recordEvent, recordMovement } from "../services/businessRecords.js";
import { enqueueNotification } from "../services/notificationOutbox.js";
import { deliveryCoordinates, profileAddresses, sameDeliveryAddress } from "../utils/profileAddresses.js";
import { safeError } from "../utils/safeLog.js";
import { checkoutKey, replayOrder } from "../utils/checkoutKey.js";
import { changeOrder } from "../services/orderLifecycle.js";
import { assertPrescriptionClassified, checkoutQuantities, consumeCheckoutPrescription } from "../services/checkoutPrescription.js";
import expressAsyncHandler from "express-async-handler";
import {
    getLocalOrderModel,
    getLocalProductModel,
    getLocalUserModel,
    getLocalSettingsModel,
} from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { getEffectivePrice } from "../utils/promotionHelper.js";
import { emitNewOrder, emitOrderStatusUpdate, emitOrderReturnUpdate } from "../config/socket.js";
import { refundTracking, returnListEntry, returnSummaryFields } from "../services/returnProgress.js";
import { calculateOrderCharges, customerPaymentMethod, money, nonNegativeAmount } from "../utils/orderPricing.js";
import { findListPage, statusFilter } from "../utils/listPage.js";

const financeOrderFields = "_id createdAt status grandTotal originalGrandTotal currency taxAmount shippingFee payment.method payment.ispaid payment.reference payment.paidAt payment.paidAmount refundDue refunds._id refunds.amount refunds.reference refunds.recordedAt refunds.returnRequestId returnRequests._id returnRequests.status returnRequests.refundAmount";

function orderWithRefundTracking(order) {
    const { returnRequests, ...financeView } = order;
    return { ...financeView, refundTracking: refundTracking({ ...financeView, returnRequests }) };
}

export const getUnreadOrdersCount = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();
    if (!OrderModel) return next(new ErrorResponse("Model not found", 400));
    const count = await OrderModel.countDocuments({ isViewed: { $ne: true }, isDeleted: false });
    res.status(200).json({ success: true, count });
});

export const markOrderViewed = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();
    if (!OrderModel) return next(new ErrorResponse("Order model not found", 500));

    const order = await OrderModel.findById(req.params.id);
    if (!order) return next(new ErrorResponse("Order not found", 404));

    order.isViewed = true;
    await order.save({ validateModifiedOnly: true });

    try {
        emitOrderStatusUpdate(order);
    } catch (socketErr) {
        safeError("[Socket.io] Failed to emit order view update:", socketErr);
    }

    res.status(200).json({ success: true, message: "Order marked as viewed" });
});

export const placeOrder = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();
    const ProductModel = getLocalProductModel();
    const UserModel = getLocalUserModel();
    const SettingsModel = getLocalSettingsModel();
    if (!OrderModel || !ProductModel || !UserModel || !SettingsModel) {
        return next(new ErrorResponse("Order models are unavailable", 500));
    }

    const { items, recipient, payment, userId } = req.body;
    if (recipient && (recipient.lat != null || recipient.lng != null)) {
        try { profileAddresses([recipient]); }
        catch { return next(new ErrorResponse("Invalid delivery coordinates", 400)); }
    }
    const isAdmin = req.user.role === "admin";
    let order;
    const identity = checkoutKey(req);
    const replay = async () => {
        const existing = await OrderModel.findOne({ checkoutKey: identity.checkoutKey }).select("+checkoutHash");
        if (!existing) return false;
        replayOrder(existing, identity.checkoutHash);
        existing.checkoutHash = undefined;
        res.status(200).json({ success: true, message: "Order already placed", order: existing });
        return true;
    };
    if (await replay()) return;
    await OrderModel.init();
    await prepareBusinessRecords();
    try {
        if (!Array.isArray(items) || !items.length || !recipient || !payment ||
            ["name", "street", "city", "phone"].some((field) =>
                typeof recipient[field] !== "string" || !recipient[field].trim()) ||
            typeof payment.method !== "string" || !payment.method.trim()) {
            throw new ErrorResponse("Items, recipient details, and payment method are required", 400);
        }
        for (const field of ["taxAmount", "shippingFee"]) {
            if (req.body[field] !== undefined) nonNegativeAmount(req.body[field], field);
        }
        if (isAdmin && payment.ispaid !== undefined && typeof payment.ispaid !== "boolean") {
            throw new ErrorResponse("Payment status must be a boolean", 400);
        }
        const status = isAdmin ? (req.body.status ?? "pending") : "pending";
        if (!["pending", "shipped", "delivered", "cancelled"].includes(status)) {
            throw new ErrorResponse("Invalid order status", 400);
        }
        if (status === "cancelled") {
            throw new ErrorResponse("Create a pending order before cancelling it", 400);
        }

        const quantities = checkoutQuantities(items);

        // The conditional stock updates and order insert commit or roll back together.
        // Deployment must use a MongoDB replica set or sharded cluster.
        order = await OrderModel.db.transaction(async (session) => {
            let orderUserId = req.user._id;
            if (isAdmin && userId) {
                const customer = await UserModel.findById(userId).session(session);
                if (!customer) throw new ErrorResponse("User not found", 404);
                orderUserId = customer._id;
            }
            const normalizedItems = [];
            const restrictedItems = [];
            // A stable ordering also reduces contention for multi-product orders.
            for (const [lineKey, quantity] of quantities) {
                const [productId, variantId] = lineKey.split(":");
                const product = await ProductModel.findById(productId).session(session);
                if (!product || product.isArchived) throw new ErrorResponse("Product not found", 404);
                assertPrescriptionClassified(product);
                if (product.requiresPrescription) restrictedItems.push({ product: productId, variantId, quantity });
                const activeVariants = product.variants.filter(variant => variant.active !== false);
                if (product.variants.length && !activeVariants.length) throw new ErrorResponse("Product variants are unavailable", 400);
                const selectedVariant = variantId ? product.variants.id(variantId) : null;
                if (variantId && (!selectedVariant || selectedVariant.active === false)) throw new ErrorResponse("Selected variant is unavailable", 400);
                if (activeVariants.length && !selectedVariant) throw new ErrorResponse("Choose a product variant", 400);
                const usesSharedStock = Boolean(selectedVariant && activeVariants.every(variant => variant.stock === 0) && product.stock > 0);
                const availableStock = selectedVariant && !usesSharedStock ? selectedVariant.stock : product.stock;
                if (availableStock < quantity) {
                    throw new ErrorResponse(`Insufficient stock for ${product.name}`, 400);
                }
                const basePrice = selectedVariant ? selectedVariant.price : product.price;
                const { price } = await getEffectivePrice(product._id, basePrice, { session });
                nonNegativeAmount(price, "Product price");
                const unitPrice = money(price);
                normalizedItems.push({ product: productId, snapshotSource: "checkout", requiresPrescription: product.requiresPrescription, name: product.name, sku: selectedVariant?.sku || "", packSize: product.packSize || "", image: product.image || "", variantId: selectedVariant?._id,
                    variantName: selectedVariant?.name || "", variantSku: selectedVariant?.sku || "", usesSharedStock,
                    quantity, price: unitPrice, originalPrice: money(basePrice), totalAmount: money(unitPrice * quantity) });
            }
            const subtotal = money(normalizedItems.reduce((sum, item) => sum + item.totalAmount, 0));
            const settings = await SettingsModel.findOne().session(session).lean() || {};
            const pricingSettings = isAdmin && req.body.shippingFee !== undefined
                ? { ...settings, advancedShipping: undefined } : settings;
            const charges = calculateOrderCharges(pricingSettings, subtotal, recipient);
            if (isAdmin) {
                // Manual orders retain the administrator's authorized overrides.
                if (req.body.taxAmount !== undefined) charges.taxAmount = money(Number(req.body.taxAmount));
                if (req.body.shippingFee !== undefined) charges.shippingFee = money(Number(req.body.shippingFee));
                if (req.body.shippingMethod) charges.shippingMethod = req.body.shippingMethod;
            }
            const method = isAdmin ? payment.method.trim() : customerPaymentMethod(settings, payment.method);
            const grandTotal = money(subtotal + charges.taxAmount + charges.shippingFee);
            nonNegativeAmount(grandTotal, "Order total");
            const candidate = new OrderModel({ ...identity, businessMigrationVersion: 1, pricingVersion: "unit-rounded-v1", userId: orderUserId, items: normalizedItems,
                ...charges, recipient, payment: { method, ispaid: isAdmin ? (payment.ispaid ?? false) : false },
                status, deliveredAt: status === "delivered" ? new Date() : undefined, grandTotal, originalGrandTotal: grandTotal });
            if (isAdmin && restrictedItems.length && !userId) throw new ErrorResponse("Select the customer whose prescription was approved.", 409);
            candidate.prescriptionId = await consumeCheckoutPrescription(session, orderUserId, restrictedItems, candidate._id);
            candidate.history.push({ action: "placed", actor: req.user._id, at: new Date(), to: status });
            if (candidate.payment.ispaid) {
                postFullPayment(candidate, req.user, payment.reference);
                candidate.history.push({ action: "payment_recorded", actor: req.user._id, at: candidate.payment.paidAt, reference: candidate.payment.reference });
            }
            await candidate.validate();
            for (const item of normalizedItems) {
                const variantStock = item.variantId && !item.usesSharedStock;
                const updated = await ProductModel.findOneAndUpdate(
                    { _id: item.product, isArchived: { $ne: true }, stock: { $gte: item.quantity }, ...(variantStock ? {
                        variants: { $elemMatch: { _id: item.variantId, active: { $ne: false }, stock: { $gte: item.quantity } } }
                    } : {}) },
                    { $inc: { revision: 1, stock: -item.quantity, sold: item.quantity, ...(variantStock ? { "variants.$.stock": -item.quantity } : {}) } },
                    { session, returnDocument: "after" },
                );
                if (!updated) throw new ErrorResponse("Stock changed. Please refresh your cart", 409);
                await recordMovement(session, { key: `sale:${candidate._id}:${item.product}:${item.variantId || "shared"}`, product: item.product, variantId: item.variantId, delta: -item.quantity, balance: variantStock ? updated.variants.id(item.variantId).stock : updated.stock, actor: req.user._id, reason: "Order placed", sourceType: "order", sourceId: String(candidate._id) });
            }
            await candidate.save({ session });
            // Completing a checkout with the same saved address can fill its previously missing pin.
            const pin = deliveryCoordinates(candidate.recipient);
            if (pin && String(orderUserId) === String(req.user._id)) {
                const customer = await UserModel.findById(orderUserId).select("addresses").session(session).lean();
                const saved = customer?.addresses?.[0];
                if (sameDeliveryAddress(saved, candidate.recipient) && !deliveryCoordinates(saved)) {
                    await UserModel.updateOne({ _id: orderUserId }, {
                        $set: { "addresses.0.lat": pin.lat, "addresses.0.lng": pin.lng },
                    }, { session });
                }
            }
            await recordEvent(session, { key: `order:${candidate._id}:placed`, aggregate: "order", recordId: candidate._id, action: "placed", actor: req.user._id, details: { total: grandTotal, currency: candidate.currency, taxAmount: charges.taxAmount, shippingFee: charges.shippingFee, shippingMethod: charges.shippingMethod } });
            await enqueueNotification(session, { key: `order:${candidate._id}:placed`, sourceType: "order", sourceId: candidate._id, eventName: "ORDER_PLACED", phone: recipient.phone, userId: candidate.userId, payload: { name: recipient.name, orderId: String(candidate._id), amount: grandTotal, status: "placed" } });
            return candidate;
        });
    } catch (error) {
        if (await replay()) return;
        if (error.code === 20 && /transaction/i.test(error.message)) {
            return next(new ErrorResponse("Checkout requires a MongoDB replica set or sharded cluster", 503));
        }
        return next(error);
    }

    // External notifications only run after the transaction has committed.
    try {
        const populated = await OrderModel.findById(order._id)
            .populate("items.product").populate("userId", "name email phone");
        emitNewOrder(populated || order);
    } catch (error) {
        safeError("Order saved but notification failed:", error);
    }
    order.checkoutKey = undefined;
    order.checkoutHash = undefined;
    return res.status(201).json({ success: true, message: "Order placed successfully", order });
});

const customerOrderFields = "createdAt status grandTotal returnSummary items._id items.product items.name items.title items.image items.quantity items.status items.variantName";
const adminOrderFields = "createdAt status grandTotal returnSummary isViewed recipient.name recipient.phone recipient.street recipient.city recipient.postalCode shippingMethod payment.method payment.ispaid";
const orderDetailFields = "createdAt updatedAt deliveredAt status grandTotal originalGrandTotal currency payment recipient shippingMethod shippingFee taxAmount isViewed cancellationReason refunds refundDue history items returnSummary returns returnRequests userId prescriptionId";

async function orderSummaries(Order, filter, query, admin) {
    const page = readPage(query);
    const [orders, total] = await Promise.all([
        Order.find(filter).select((admin ? adminOrderFields : customerOrderFields) + " " + returnSummaryFields)
            .sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
        Order.countDocuments(filter),
    ]);
    if (!admin) {
        const ids = [...new Set(orders.flatMap(order => (order.items || []).map(item => item.product).filter(Boolean).map(String)))];
        const catalog = ids.length ? await getLocalProductModel().find({ _id: { $in: ids } })
            .select("name slug image images.url images.filePath isArchived").lean() : [];
        const byId = new Map(catalog.map(product => [String(product._id), product]));
        for (const order of orders) {
            for (const item of order.items || []) {
                if (!item.product) continue;
                const product = byId.get(String(item.product));
                item.name ||= item.title || product?.name;
                item.image ||= product?.image || product?.images?.[0]?.url || product?.images?.[0]?.filePath;
                item.product = { _id: item.product, ...(product?.slug && !product.isArchived && { slug: product.slug }) };
            }
        }
    }
    return { success: true, orders: orders.map(returnListEntry), pagination: pagination(page, total) };
}

export const getAllOrder = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();

    if (!OrderModel) return next(new ErrorResponse("Model not found!", 400));

    const filter = { isDeleted: false, ...statusFilter(req.query.status, ["pending", "shipped", "delivered", "cancelled"]) };
    const view = readView(req.query, ["summary"]);
    if (view && req.user.role !== "finance") {
        res.set("Cache-Control", "private, no-store");
        return res.json(await orderSummaries(OrderModel, filter, req.query, true));
    }
    const { records, pagination } = await findListPage(OrderModel, filter, req.query);
    const orders = await records.select(returnSummaryFields + " " + (req.user.role === "finance"
        ? "_id createdAt grandTotal payment.ispaid payment.method status"
        : "_id createdAt recipient.name recipient.phone recipient.street recipient.city recipient.postalCode grandTotal shippingMethod payment.ispaid payment.method status isViewed"));

    return res.set("Cache-Control", "no-store").json({
        success: true,
        message: "All orders fetched.",
        orders: orders.map(returnListEntry), pagination,
    });
});

export const getUserOrders = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();

    if (!OrderModel) return next(new ErrorResponse("Model not found!", 400));

    if (readView(req.query, ["summary"])) {
        res.set("Cache-Control", "private, no-store");
        return res.json(await orderSummaries(OrderModel, { userId: req.user._id, isDeleted: false }, req.query, false));
    }

    const { records, pagination } = await findListPage(OrderModel, {
        userId: req.user._id,
        isDeleted: false,
    }, req.query);
    const orders = await records.select(`${returnSummaryFields} _id createdAt grandTotal status items.product items.name items.title items.image items.quantity items.status`)
        .populate("items.product", "name image");

    return res
        .set("Cache-Control", "no-store")
        .json({ success: true, message: "User orders fetched.", orders: orders.map(returnListEntry), pagination });
});

export const getOrderById = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();

    if (!OrderModel) return next(new ErrorResponse("Model not found!", 400));

    if (req.user.role === "finance") {
        const order = await OrderModel.findOne({ _id: req.params.id, isDeleted: false }).select(financeOrderFields).lean();
        if (!order) throw new ErrorResponse("Order not found", 404);
        return res.set("Cache-Control", "no-store").json({ success: true, order: orderWithRefundTracking(order) });
    }

    const view = readView(req.query, ["detail"]);
    const detail = OrderModel.findOne({
        _id: req.params.id,
        isDeleted: false,
        ...(req.user.role === "admin" ? {} : { userId: req.user._id }),
    });
    if (view) {
        detail.select(orderDetailFields)
            .populate("items.product", "name slug image images.url images.filePath")
            .populate("userId", "name email phone");
        res.set("Cache-Control", "private, no-store");
    } else {
        detail.populate({ path: "items.product", model: "Product" }).populate("userId");
    }
    const order = await detail;
    if (!order) return next(new ErrorResponse("Order not found", 404));

    if (!view && req.user?.role === "admin" && !order.isViewed) {
        order.isViewed = true;
        await order.save({ validateModifiedOnly: true });

        try {
            emitOrderStatusUpdate(order);
        } catch (socketErr) {
            safeError("[Socket.io] Failed to emit order view update:", socketErr);
        }
    }

    return res
        .status(200)
        .json({ success: true, message: "Order fetched.", order, ...(req.user.role === "admin" ? { refundTracking: refundTracking(order) } : {}) });
});

const lifecycleHandler = action => expressAsyncHandler(async (req, res) => {
    const { order, changed } = await changeOrder(req.params.id, req.user, action, { ...req.body, itemId: req.params.itemId });
    if (changed) {
        try {
            if (action === "refund") emitOrderReturnUpdate(order);
            else emitOrderStatusUpdate(order);
        } catch (error) { safeError("Order notification failed", error); }
    }
    if (req.user.role === "finance") {
        const paymentView = await getLocalOrderModel().findById(req.params.id).select(financeOrderFields).lean();
        return res.set("Cache-Control", "no-store").json({ success: true, message: "Order updated.", order: orderWithRefundTracking(paymentView) });
    }
    res.json({ success: true, message: "Order updated.", order, ...(req.user.role === "admin" ? { refundTracking: refundTracking(order) } : {}) });
});
export const updateOrderStatus = lifecycleHandler("status");
export const updatePaymentStatus = lifecycleHandler("payment");
export const deleteOrder = lifecycleHandler("delete");
export const cancelOrder = lifecycleHandler("cancel");
export const cancelOrderItem = lifecycleHandler("cancelItem");
export const recordRefund = lifecycleHandler("refund");

export const getDashboardStats = expressAsyncHandler(async (req, res, next) => {
    const OrderModel = getLocalOrderModel();
    const ProductModel = getLocalProductModel();
    const UserModel = getLocalUserModel();

    if (!OrderModel || !ProductModel || !UserModel) {
        return next(new ErrorResponse("Model not found!", 400));
    }

    const end = req.query.endDate ? new Date(req.query.endDate) : new Date();
    const start = req.query.startDate ? new Date(req.query.startDate) : new Date(end.getTime() - 30 * 86400000);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
        return next(new ErrorResponse("Invalid dashboard date range", 400));
    }
    const dateFilter = { isDeleted: false, createdAt: { $gte: start, $lte: end } };
    const duration = end.getTime() - start.getTime() + 1;
    const previousStart = new Date(start.getTime() - duration);
    const previousEnd = new Date(start.getTime() - 1);
    const aggregateTotals = async match => {
        const [summary] = await OrderModel.aggregate([
            { $match: match },
            { $group: {
                _id: null,
                orders: { $sum: 1 },
                paidSales: { $sum: { $cond: [
                    { $and: [{ $eq: ["$payment.ispaid", true] }, { $ne: ["$status", "cancelled"] }] },
                    { $ifNull: ["$grandTotal", 0] }, 0,
                ] } },
                average: { $avg: { $cond: [
                    { $ne: ["$status", "cancelled"] }, { $ifNull: ["$grandTotal", 0] }, null,
                ] } },
            } },
        ]);
        return summary || { orders: 0, paidSales: 0, average: 0 };
    };
    const [current, previous] = await Promise.all([
        aggregateTotals(dateFilter),
        aggregateTotals({ isDeleted: false, createdAt: { $gte: previousStart, $lte: previousEnd } }),
    ]);
    const totalSales = current.paidSales;
    const totalOrders = current.orders;
    const averageOrderValue = current.average || 0;
    const percentageChange = (now, before) => before === 0 ? null : Math.round((now - before) / before * 1000) / 10;
    const trends = { revenue: percentageChange(totalSales, previous.paidSales),
        orders: percentageChange(totalOrders, previous.orders) };
    const totalProducts = await ProductModel.countDocuments();
    const totalUsers = await UserModel.countDocuments();
    const dailySalesFilter = { ...dateFilter, "payment.ispaid": true, status: { $ne: "cancelled" } };

    const dailySales = await OrderModel.aggregate([
        {
            $match: dailySalesFilter,
        },
        {
            $group: {
                _id: {
                    $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
                },
                total: { $sum: "$grandTotal" },
                count: { $sum: 1 },
            },
        },
        { $sort: { _id: 1 } },
    ]);

    const categoryStats = await ProductModel.aggregate([
        {
            $group: {
                _id: "$category",
                count: { $sum: 1 },
                totalSold: { $sum: "$sold" },
            },
        },
        {
            $lookup: {
                from: "categories",
                localField: "_id",
                foreignField: "_id",
                as: "categoryInfo",
            },
        },
        { $unwind: "$categoryInfo" },
        {
            $project: {
                name: "$categoryInfo.name",
                count: 1,
                totalSold: 1,
            },
        },
    ]);

    // 3. Order Status Analysis - filtered by date
    const orderStatusStats = await OrderModel.aggregate([
        { $match: dateFilter },
        {
            $group: {
                _id: "$status",
                count: { $sum: 1 },
            },
        },
    ]);

    // 4. Inventory Alerts
    const outOfStockItems = await ProductModel.find({
        $or: [
            { stock: 0 },
            { stock: { $lte: 0 } },
            { stock: null },
            { stock: { $exists: false } },
        ],
    }).select("name stock price image");

    const lowStockItems = await ProductModel.find({
        stock: { $gt: 0 },
        $expr: { $lte: ["$stock", { $cond: [
            { $and: [{ $isNumber: "$lowStock" }, { $gte: ["$lowStock", 0] }] }, "$lowStock", 5
        ] }] },
    }).select("name stock price image");

    return res.status(200).json({
        success: true,
        stats: {
            totalSales,
            averageOrderValue,
            trends,
            comparison: { startDate: previousStart, endDate: previousEnd },
            revenueDefinition: "Paid, non-cancelled orders created in the selected period",
            totalOrders,
            totalProducts,
            totalUsers,
            dailySales,
            categoryStats,
            orderStatusStats,
            inventory: {
                outOfStock: outOfStockItems,
                lowStock: lowStockItems,
                outOfStockCount: outOfStockItems.length,
                lowStockCount: lowStockItems.length,
            },
        },
    });
});
