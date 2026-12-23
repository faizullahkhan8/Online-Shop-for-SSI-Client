import { getLocalOrderModel, getLocalProductModel } from "../config/localDb.js";
import { prepareBusinessRecords, recordEvent, recordMovement } from "./businessRecords.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { money } from "../utils/orderPricing.js";
import { returnProgress } from "./returnProgress.js";
import { emitOrderReturnUpdate } from "../config/socket.js";
import { safeError } from "../utils/safeLog.js";

function announceReturnChange(order) {
    try { emitOrderReturnUpdate(order); }
    catch (error) { safeError("Return notification failed", error); }
}

export const returnStatuses = ["requested", "approved", "received", "completed", "rejected"];
const windowMs = 7 * 24 * 60 * 60 * 1000;
const transitions = {
    requested: { approve: "approved", reject: "rejected" },
    approved: { receive: "received", reject: "rejected" },
    received: { complete: "completed", refund: "completed" },
};
const objectId = /^[a-f0-9]{24}$/i;
const requestKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function requiredText(value, label, max) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max)
        throw new ErrorResponse(`Enter ${label} of up to ${max} characters.`, 400);
    return value.trim();
}

export function returnDeadline(order) {
    const delivery = order.deliveredAt ?? order.history.findLast(event => event.to === "delivered")?.at;
    return delivery ? new Date(Number(delivery) + windowMs) : null;
}

function eligibleProduct(order, line, product) {
    // Checkout accepts older catalog entries without this flag. Keep that behavior for requests,
    // while excluding items marked prescription-only now or at purchase.
    return line.status !== "cancelled" && product && !product.requiresPrescription &&
        (line.requiresPrescription === false || (line.requiresPrescription === undefined && !order.prescriptionId));
}

function remainingQuantity(order, line) {
    const claimed = order.returnRequests
        .filter(request => request.status !== "rejected" && String(request.itemId) === String(line._id))
        .reduce((sum, request) => sum + request.quantity, 0);
    return Math.max(0, line.quantity - claimed);
}

export async function loadReturnOrder(id, actor, { session, ownerOnly = false } = {}) {
    if (!objectId.test(id)) throw new ErrorResponse("Invalid order ID.", 400);
    const restrictToOwner = ownerOnly || actor.role !== "admin";
    const query = getLocalOrderModel().findOne({
        _id: id, isDeleted: false, ...(restrictToOwner ? { userId: actor._id } : {}),
    });
    const order = await query.session(session ?? null);
    if (!order) throw new ErrorResponse("Order not found.", 404);
    return order;
}

export async function returnOrderView(order, actor) {
    const deadline = returnDeadline(order);
    let eligibleItems = [];
    if (order.userId?.equals(actor._id) && order.status === "delivered" && deadline && Date.now() <= Number(deadline)) {
        const products = await getLocalProductModel().find({ _id: { $in: order.items.map(line => line.product) } })
            .select("requiresPrescription").lean();
        const byId = new Map(products.map(product => [String(product._id), product]));
        eligibleItems = order.items.filter(line => eligibleProduct(order, line, byId.get(String(line.product))))
            .map(line => ({ id: line._id, name: line.name || "Order item", variant: line.variantName, quantity: remainingQuantity(order, line) }))
            .filter(line => line.quantity > 0);
    }
    const items = order.items.map(line => ({ id: line._id, name: line.name || "Order item", variant: line.variantName }));
    const progress = await returnProgress(order);
    return { requests: order.returnRequests.map(request => ({ ...request.toObject(), progress: progress[request._id] })), deadline, eligibleItems, items };
}

export async function requestOrderReturn(id, actor, data, key) {
    if (typeof key !== "string" || !requestKey.test(key)) throw new ErrorResponse("A valid return request key is required.", 400);
    const { kind, itemId, quantity } = data;
    if (!["return", "exchange"].includes(kind) || typeof itemId !== "string" || !objectId.test(itemId) ||
        !Number.isSafeInteger(quantity) || quantity < 1) throw new ErrorResponse("Select a valid item and quantity.", 400);
    const reason = requiredText(data.reason, "a reason", 500);
    const Order = getLocalOrderModel();
    await prepareBusinessRecords();
    const { order, changed } = await Order.db.transaction(async session => {
        const order = await loadReturnOrder(id, actor, { session, ownerOnly: true });
        const existing = order.returnRequests.id(key);
        if (existing) {
            if (existing.kind !== kind || String(existing.itemId) !== itemId.toLowerCase() || existing.quantity !== quantity || existing.reason !== reason)
                throw new ErrorResponse("This request key already belongs to a different request.", 409);
            return { order, changed: false };
        }
        const deadline = returnDeadline(order);
        if (order.status !== "delivered" || !deadline || Date.now() > Number(deadline))
            throw new ErrorResponse("The order must be delivered and within its 7-day return window.", 409);
        const line = order.items.id(itemId);
        if (!line) throw new ErrorResponse("Order item not found.", 404);
        const product = await getLocalProductModel().findById(line.product).select("requiresPrescription").session(session);
        if (!eligibleProduct(order, line, product))
            throw new ErrorResponse("This item requires a manual review. Contact customer support.", 409);
        if (quantity > remainingQuantity(order, line))
            throw new ErrorResponse("This quantity exceeds the remaining returnable items.", 409);
        order.returnRequests.push({ _id: key, itemId, kind, quantity, reason });
        await order.save({ session });
        await recordEvent(session, { key: `order-return:${order._id}:${key}:requested`, aggregate: "order", recordId: order._id,
            actor: actor._id, action: `${kind}_requested`, details: { requestId: key, itemId, quantity } });
        return { order, changed: true };
    });
    if (changed) announceReturnChange(order);
    return order.returnRequests.id(key);
}

async function updateReturnStock(order, line, request, actor, session, delta) {
    const Product = getLocalProductModel();
    const product = await Product.findById(line.product).session(session);
    const variant = line.variantId && product?.variants.id(line.variantId);
    const activeVariants = product?.variants.filter(entry => entry.active !== false) || [];
    if (!eligibleProduct(order, line, product) || product.isArchived ||
        (line.variantId ? !variant || variant.active === false : activeVariants.length > 0)) {
        throw new ErrorResponse("This item cannot be put into saleable stock or issued as a replacement.", 409);
    }
    const sharedNow = variant && activeVariants.every(entry => entry.stock === 0) && (product.stock > 0 || line.usesSharedStock);
    if (delta < 0 && variant && !line.usesSharedStock && sharedNow) {
        throw new ErrorResponse("The original variant is out of stock for this replacement.", 409);
    }
    if (delta > 0 && (line.requiresPrescription !== false || product.requiresPrescription !== false ||
        (variant && Boolean(line.usesSharedStock) !== Boolean(sharedNow)))) {
        throw new ErrorResponse("Quarantine this item because its original saleable stock cannot be verified.", 409);
    }
    const trackVariant = variant && !sharedNow;
    if (delta < 0 && (product.stock < -delta || (trackVariant && variant.stock < -delta))) {
        throw new ErrorResponse("The original item or variant is out of stock for this replacement.", 409);
    }
    const filter = { _id: product._id, ...(trackVariant ? { "variants._id": variant._id } : {}) };
    await Product.updateOne(filter, { $inc: { stock: delta, revision: 1, ...(trackVariant ? { "variants.$.stock": delta } : {}) } }, { session });
    await recordMovement(session, { key: `order-return:${order._id}:${request._id}:${delta > 0 ? "restock" : "replacement"}`,
        product: product._id, variantId: trackVariant ? variant._id : undefined, delta,
        balance: (trackVariant ? variant.stock : product.stock) + delta, actor: actor._id,
        reason: delta > 0 ? "Inspected return restocked" : "Replacement dispatched", sourceType: "order", sourceId: String(order._id) });
}

export async function advanceOrderReturn(id, key, actor, data) {
    if (!requestKey.test(key)) throw new ErrorResponse("Return request not found.", 404);
    const Order = getLocalOrderModel();
    await prepareBusinessRecords();
    const { order, request } = await Order.db.transaction(async session => {
        const order = await loadReturnOrder(id, actor, { session });
        const request = order.returnRequests.id(key);
        if (!request) throw new ErrorResponse("Return request not found.", 404);
        const { action, expectedStatus, disposition } = data;
        if (request.status !== expectedStatus) throw new ErrorResponse("The request changed. Refresh and try again.", 409);
        const allowed = transitions[request.status];
        const next = typeof action === "string" && allowed && Object.hasOwn(allowed, action) ? allowed[action] : null;
        if (!next) throw new ErrorResponse("This action is unavailable at the current stage.", 409);
        const line = order.items.id(request.itemId);
        if (!line) throw new ErrorResponse("Order item not found.", 409);

        if (action === "reject") request.decisionNote = requiredText(data.reason, "a rejection reason", 500);
        if (action === "receive") {
            if (!["quarantine", "restock"].includes(disposition)) throw new ErrorResponse("Select an inspection outcome.", 400);
            if (disposition === "restock") await updateReturnStock(order, line, request, actor, session, request.quantity);
            request.disposition = disposition;
        }
        if (["complete", "refund"].includes(action)) {
            if (request.kind === "exchange" && action === "complete") {
                request.replacementReference = requiredText(data.reference, "a replacement dispatch reference", 200);
                await updateReturnStock(order, line, request, actor, session, -request.quantity);
            } else {
                const refundedUnits = order.returnRequests.filter(previous => previous.refundAmount !== undefined &&
                    previous.status === "completed" && String(previous.itemId) === String(line._id))
                    .reduce((sum, previous) => sum + previous.quantity, 0);
                const portion = units => money(line.totalAmount * units / line.quantity);
                const amount = money(portion(refundedUnits + request.quantity) - portion(refundedUnits));
                if (amount > 0 && !order.payment.ispaid) throw new ErrorResponse("Verify the original payment before approving the refund amount.", 409);
                const remainingPaid = Math.max(0, money((order.payment.paidAmount ?? order.grandTotal) - order.refundDue));
                request.refundAmount = Math.min(amount, remainingPaid);
                order.refundDue = money(order.refundDue + request.refundAmount);
            }
        }
        const from = request.status;
        request.status = next;
        await order.save({ session });
        await recordEvent(session, { key: `order-return:${order._id}:${key}:${next}`, aggregate: "order", recordId: order._id,
            actor: actor._id, action: `${request.kind}_${next}`, details: { requestId: key, from, to: next,
                disposition: request.disposition, refundAmount: request.refundAmount, reference: request.replacementReference } });
        return { order, request };
    });
    announceReturnChange(order);
    return request;
}
