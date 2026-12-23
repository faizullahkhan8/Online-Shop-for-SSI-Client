import { Router } from "express";
import { authorize, isAuth } from "../middlewares/auth.middleware.js";
import { financeRoles } from "../utils/staffRoles.js";
import asyncHandler from "express-async-handler";
import { getLocalOrderModel } from "../config/localDb.js";
import { findListPage, statusFilter } from "../utils/listPage.js";
import { advanceOrderReturn, loadReturnOrder, requestOrderReturn, returnOrderView, returnStatuses } from "../services/orderReturns.js";
import {
    getAllOrder,
    placeOrder,
    getUserOrders,
    getOrderById,
    updateOrderStatus,
    updatePaymentStatus,
    deleteOrder,
    getDashboardStats,
    cancelOrder,
    cancelOrderItem,
    recordRefund,
    getUnreadOrdersCount,
    markOrderViewed,
} from "../controllers/order.controller.js";

const router = new Router();

router.post("/place-order", isAuth, authorize(["user", "admin"]), placeOrder);
router.get("/get-all", isAuth, authorize(financeRoles), getAllOrder);

// Dashboard stats (admin only) - must be above /:id
router.get("/dashboard-stats", isAuth, authorize("admin"), getDashboardStats);
router.get("/unread-count", isAuth, authorize("admin"), getUnreadOrdersCount);
router.patch("/:id/mark-viewed", isAuth, authorize("admin"), markOrderViewed);

router.get("/my-orders", isAuth, getUserOrders);
router.get("/returns", isAuth, authorize("admin"), asyncHandler(async (req, res) => {
    const { status } = statusFilter(req.query.status ?? "requested", returnStatuses);
    const filter = { isDeleted: false, "returnRequests.status": status ?? { $in: returnStatuses } };
    const { records, pagination } = await findListPage(getLocalOrderModel(), filter, req.query);
    const orders = await records.select("returnRequests items._id items.name");
    const requests = orders.flatMap(order => order.returnRequests
        .filter(request => !status || request.status === status)
        .map(request => ({ ...request, orderId: order._id,
            itemName: order.items.find(line => String(line._id) === String(request.itemId))?.name || "Order item" })));
    res.set("Cache-Control", "no-store").json({ requests, pagination });
}));
router.get("/:id/returns", isAuth, authorize(["user", "admin"]), asyncHandler(async (req, res) => {
    const order = await loadReturnOrder(req.params.id, req.user);
    res.set("Cache-Control", "no-store").json(await returnOrderView(order, req.user));
}));
router.post("/:id/returns", isAuth, authorize(["user", "admin"]), asyncHandler(async (req, res) => {
    const request = await requestOrderReturn(req.params.id, req.user, req.body || {}, req.get("Idempotency-Key"));
    res.status(201).json({ request });
}));
router.patch("/:id/returns/:key", isAuth, authorize("admin"), asyncHandler(async (req, res) => {
    const request = await advanceOrderReturn(req.params.id, req.params.key, req.user, req.body || {});
    res.json({ request });
}));
router.get("/:id", isAuth, getOrderById);
router.patch("/update/:id", isAuth, authorize("admin"), updateOrderStatus);
router.patch("/payment/:id", isAuth, authorize(financeRoles), updatePaymentStatus);
router.delete("/delete/:id", isAuth, authorize("admin"), deleteOrder);

router.post("/:id/refunds", isAuth, authorize(financeRoles), recordRefund);

// Cancellation routes
router.put("/:id/cancel", isAuth, cancelOrder);
router.put(
    "/:id/items/:itemId/cancel",
    isAuth,
    authorize("admin"),
    cancelOrderItem,
);

export default router;
