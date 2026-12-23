import { getLocalOrderModel } from "../config/localDb.js";
import { money } from "../utils/orderPricing.js";
import { businessModels, prepareBusinessRecords, recordEvent } from "./businessRecords.js";
import { refundBalances } from "./returnProgress.js";

async function findUnambiguousMatch(order, session) {
    const approved = order.returnRequests.filter(request => request.status === "completed" && request.refundAmount > 0);
    if (approved.length !== 1 || approved[0].refundAmount !== money(order.refundDue) ||
        order.history.some(event => ["cancel", "cancelItem"].includes(event.action))) return null;

    const request = approved[0];
    const refunds = order.refunds.filter(refund => !refund.returnRequestId);
    if (!refunds.length || order.refunds.some(refund => refund.returnRequestId && refund.returnRequestId !== request._id) ||
        money(order.refunds.reduce((sum, refund) => sum + refund.amount, 0)) > request.refundAmount) return null;

    const keys = new Map(order.history.flatMap((event, index) => event.action === "refund"
        ? [[event.reference, `order:${order._id}:${index + 1}`]] : []));
    const approvedKey = `order-return:${order._id}:${request._id}:completed`;
    const events = await businessModels().Event.find({ key: { $in: [approvedKey, ...refunds.map(refund => keys.get(refund.reference)).filter(Boolean)] } })
        .session(session ?? null).lean();
    const approval = events.find(event => event.key === approvedKey);
    if (approval?.details?.refundAmount !== request.refundAmount || !approval?.createdAt) return null;
    const verified = refunds.every(refund => refund.amount > 0 && refund.recordedAt >= approval.createdAt && events.some(event =>
        event.key === keys.get(refund.reference) && event.action === "refund" && event.details?.amount === refund.amount && event.createdAt >= approval.createdAt));
    return verified ? { request, refunds } : null;
}

export async function reconcileLegacyReturnRefunds({ apply = false, orderId } = {}) {
    const Order = getLocalOrderModel();
    if (apply) await prepareBusinessRecords();
    const filter = { "returnRequests.refundAmount": { $gt: 0 }, refunds: { $elemMatch: { returnRequestId: { $exists: false } } },
        ...(orderId ? { _id: orderId } : {}) };
    const result = { matched: [], review: [] };
    for await (const candidate of Order.find(filter).select("_id").lean().cursor()) {
        const reconcile = async session => {
            const order = await Order.findOne({ ...filter, _id: candidate._id }).session(session ?? null);
            if (!order || !refundBalances(order).reviewRequired) return null;
            const match = await findUnambiguousMatch(order, session);
            if (!match) return { review: String(order._id) };
            if (apply) {
                for (const refund of match.refunds) refund.returnRequestId = match.request._id;
                await order.save({ session, validateModifiedOnly: true });
                for (const refund of match.refunds) await recordEvent(session, {
                    key: `return-refund-link:${order._id}:${refund._id}`, aggregate: "order", recordId: order._id, action: "legacy_return_refund_linked",
                    details: { refundId: refund._id, returnRequestId: match.request._id },
                });
            }
            return { matched: { orderId: String(order._id), count: match.refunds.length } };
        };
        const entry = apply ? await Order.db.transaction(reconcile) : await reconcile();
        if (entry?.review) result.review.push(entry.review);
        if (entry?.matched) result.matched.push(entry.matched);
    }
    return result;
}
