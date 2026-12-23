import { money } from "../utils/orderPricing.js";
import { businessModels } from "./businessRecords.js";

export const returnSummaryFields = "refundDue refunds.amount refunds.returnRequestId refunds.recordedAt returnRequests._id returnRequests.kind returnRequests.status returnRequests.refundAmount returnRequests.replacementReference returnRequests.updatedAt";

export function refundBalances(order) {
    const paidByRequest = new Map();
    let paid = 0;
    let unlinked = 0;
    for (const refund of order.refunds ?? []) {
        paid = money(paid + refund.amount);
        if (refund.returnRequestId) {
            const id = refund.returnRequestId;
            paidByRequest.set(id, money((paidByRequest.get(id) ?? 0) + refund.amount));
        } else unlinked = money(unlinked + refund.amount);
    }

    let approvedForReturns = 0;
    const requests = [];
    for (const request of order.returnRequests ?? []) {
        if (request.status !== "completed" || !(request.refundAmount > 0)) continue;
        approvedForReturns = money(approvedForReturns + request.refundAmount);
        const outstanding = Math.max(0, money(request.refundAmount - (paidByRequest.get(request._id) ?? 0)));
        if (outstanding) requests.push({ id: request._id, outstanding });
    }

    const orderOnlyDue = Math.max(0, money((order.refundDue ?? 0) - approvedForReturns));
    return {
        paidByRequest,
        orderOutstanding: Math.max(0, money(orderOnlyDue - unlinked)),
        totalOutstanding: Math.max(0, money((order.refundDue ?? 0) - paid)),
        reviewRequired: unlinked > orderOnlyDue && requests.length > 0,
        requests,
    };
}

export function refundTracking(order) {
    const { orderOutstanding, totalOutstanding, reviewRequired, requests } = refundBalances(order);
    return { orderOutstanding, totalOutstanding, reviewRequired, requests };
}

function progressStage(request, paidByRequest) {
    if (request.status !== "completed") return request.status;
    if (request.replacementReference) return "replacement_dispatched";
    if (!(request.refundAmount > 0)) return "no_refund_due";
    const paid = paidByRequest.get(request._id) ?? 0;
    if (paid >= request.refundAmount) return "payment_returned";
    return paid > 0 ? "partially_refunded" : "refund_pending";
}

const closed = new Set(["payment_returned", "replacement_dispatched", "no_refund_due", "rejected"]);

export function returnListEntry(order) {
    const { returnRequests = [], refunds, refundDue, ...entry } = order;
    if (!returnRequests.length) return { ...entry, returnSummary: null };
    const { paidByRequest } = refundBalances({ returnRequests, refunds, refundDue });
    const payoutTime = new Map();
    for (const refund of refunds ?? []) if (refund.returnRequestId) {
        const id = refund.returnRequestId;
        payoutTime.set(id, Math.max(payoutTime.get(id) ?? 0, Number(refund.recordedAt ?? 0)));
    }
    const stages = returnRequests.map(request => ({ request, stage: progressStage(request, paidByRequest),
        updated: Math.max(Number(request.updatedAt ?? 0), payoutTime.get(request._id) ?? 0) }));
    const active = stages.filter(entry => !closed.has(entry.stage));
    const current = (active.length ? active : stages).reduce((latest, entry) => entry.updated >= latest.updated ? entry : latest);
    return { ...entry, returnSummary: { stage: current.stage, kind: current.request.kind, openCount: active.length } };
}

export async function returnProgress(order) {
    if (!order.returnRequests.length) return {};
    const events = await businessModels().Event.find({ key: new RegExp(`^order-return:${order._id}:`) })
        .select("key createdAt").lean();
    const { paidByRequest } = refundBalances(order);
    const milestones = new Map(events.map(event => [event.key, event.createdAt]));
    const payoutDates = new Map();
    for (const refund of order.refunds) {
        if (!refund.returnRequestId || !refund.recordedAt) continue;
        const dates = payoutDates.get(refund.returnRequestId) ?? [];
        dates.push(refund.recordedAt);
        payoutDates.set(refund.returnRequestId, dates);
    }

    return Object.fromEntries(order.returnRequests.map(request => {
        const stage = progressStage(request, paidByRequest);
        const at = status => milestones.get(`order-return:${order._id}:${request._id}:${status}`);
        const steps = [{ stage: "requested", at: at("requested") ?? request.createdAt }];
        if (at("approved") || ["approved", "received", "completed"].includes(request.status))
            steps.push({ stage: "approved", at: at("approved") });
        if (["received", "completed"].includes(request.status))
            steps.push({ stage: "received", at: at("received") });
        if (request.status === "rejected") steps.push({ stage, at: at("rejected") });
        if (request.status === "completed") {
            if (request.refundAmount > 0) {
                steps.push({ stage: "refund_pending", at: at("completed") });
                const dates = (payoutDates.get(request._id) ?? []).sort((a, b) => Number(a) - Number(b));
                if (dates.length > 1 || stage === "partially_refunded") steps.push({ stage: "partially_refunded", at: dates[0] });
                if (stage === "payment_returned") steps.push({ stage, at: dates.at(-1) });
            } else steps.push({ stage, at: at("completed") });
        }
        return [request._id, { stage, steps, refundedAmount: paidByRequest.get(request._id) ?? 0 }];
    }));
}
