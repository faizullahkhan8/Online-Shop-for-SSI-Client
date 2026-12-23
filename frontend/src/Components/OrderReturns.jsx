import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import apiClient from "../api/apiClient";
import { usePendingActions } from "../hooks/usePendingActions";
import Button from "../UI/Button";
import { QueryError } from "../UI/QueryState";
import { ReturnTimeline } from "./ReturnProgress";
import { refreshReturnQueries } from "../hooks/useReturnUpdates";

export const returnStatusLabels = {
    requested: "Requested", approved: "Approved", received: "Received",
    completed: "Completed", rejected: "Rejected",
};
const fieldClass = "mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm";

function CustomerReturnForm({ items, submit, busy }) {
    const [itemId, setItemId] = useState("");
    const [kind, setKind] = useState("return");
    const [quantity, setQuantity] = useState("1");
    const [reason, setReason] = useState("");
    const selected = items.find(item => item.id === itemId);
    const handleSubmit = async event => {
        event.preventDefault();
        if (await submit({ itemId, kind, quantity: Number(quantity), reason })) {
            setItemId("");
            setQuantity("1");
            setReason("");
        }
    };
    return <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-gray-200 p-4">
        <h3 className="font-semibold">Request a return or exchange</h3>
        <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Item
                <select required className={fieldClass} value={selected ? itemId : ""} onChange={event => { setItemId(event.target.value); setQuantity("1"); }} disabled={busy}>
                    <option value="">Choose an item</option>
                    {items.map(item => <option key={item.id} value={item.id}>{item.name}{item.variant ? ` · ${item.variant}` : ""}</option>)}
                </select>
            </label>
            <label className="text-sm">Request type
                <select className={fieldClass} value={kind} onChange={event => setKind(event.target.value)} disabled={busy}>
                    <option value="return">Return</option>
                    <option value="exchange">Exchange for the same item</option>
                </select>
            </label>
        </div>
        <label className="block max-w-32 text-sm">Quantity
            <input required type="number" min="1" max={selected?.quantity ?? 1} step="1" value={quantity}
                className={fieldClass} onChange={event => setQuantity(event.target.value)} disabled={busy} />
        </label>
        <label className="block text-sm">Reason
            <textarea required maxLength={500} rows={3} className={fieldClass} value={reason} onChange={event => setReason(event.target.value)} disabled={busy} />
        </label>
        <Button type="submit" loading={busy} disabled={!selected}>{busy ? "Submitting…" : "Submit request"}</Button>
    </form>;
}

function StaffReturnActions({ request, busy, advance }) {
    const [reason, setReason] = useState("");
    const [disposition, setDisposition] = useState("quarantine");
    const [reference, setReference] = useState("");
    const run = (action, input) => advance(request, { action, expectedStatus: request.status, ...input });
    const submitStyle = "h-auto min-h-11 max-w-full whitespace-normal py-2 text-center";

    return <div className="space-y-3 border-t pt-3">
        {request.status === "requested" && <Button variant="outline" disabled={busy} onClick={() => run("approve")}>Approve request</Button>}
        {request.status === "approved" && <form className="space-y-2" onSubmit={event => { event.preventDefault(); run("receive", { disposition }); }}>
            <label className="block text-sm">Inspection outcome
                <select className={fieldClass} value={disposition} onChange={event => setDisposition(event.target.value)} disabled={busy}>
                    <option value="quarantine">Quarantine</option>
                    <option value="restock">Restock inspected item</option>
                </select>
            </label>
            <Button type="submit" className={submitStyle} disabled={busy}>Confirm item received</Button>
        </form>}
        {["requested", "approved"].includes(request.status) && <form className="space-y-2" onSubmit={event => { event.preventDefault(); run("reject", { reason }); }}>
            <label className="block text-sm">Rejection reason
                <input required maxLength={500} className={fieldClass} value={reason} onChange={event => setReason(event.target.value)} disabled={busy} />
            </label>
            <Button type="submit" variant="outline" disabled={busy}>Reject request</Button>
        </form>}
        {request.status === "received" && <form className="space-y-2" onSubmit={event => { event.preventDefault(); run("complete", { reference }); }}>
            {request.kind === "exchange" && <label className="block text-sm">Replacement dispatch reference
                <input required maxLength={200} className={fieldClass} value={reference} onChange={event => setReference(event.target.value)} disabled={busy} />
            </label>}
            <div className="flex flex-wrap gap-2">
                <Button type="submit" className={submitStyle} disabled={busy}>{request.kind === "exchange" ? "Confirm replacement dispatched" : "Approve refund amount"}</Button>
                {request.kind === "exchange" && <Button variant="outline" className={submitStyle} disabled={busy} onClick={() => run("refund")}>Approve refund instead</Button>}
            </div>
        </form>}
    </div>;
}

export default function OrderReturns({ orderId, staff = false }) {
    const queryClient = useQueryClient();
    const userId = useSelector(state => state.auth.user?._id);
    const { hash } = useLocation();
    const section = useRef(null);
    useEffect(() => {
        if (hash !== "#returns") return;
        if (staff) section.current?.focus({ preventScroll: true });
        section.current?.scrollIntoView();
    }, [hash, orderId, staff]);
    const queryKey = ["order-returns", orderId, userId, staff];
    const { data, isPending, isError, refetch } = useQuery({
        queryKey,
        queryFn: async ({ signal }) => (await apiClient.get(`/orders/${orderId}/returns`, { signal })).data,
    });
    const { pending, run } = usePendingActions();
    const [errors, setErrors] = useState({});
    const requestKey = useRef(null);
    const mutate = (key, task) => run(key, "Saving…", async () => {
        setErrors(previous => ({ ...previous, [key]: "" }));
        try {
            await task();
            await refreshReturnQueries(queryClient, orderId);
            void queryClient.invalidateQueries({ queryKey: ["products"] });
            return true;
        } catch (error) {
            setErrors(previous => ({ ...previous, [key]: error.response?.data?.message || "Could not confirm the update. Please try again." }));
            if (!error.response || error.response.status === 409) void refetch();
            return false;
        }
    });
    const submit = payload => mutate("create", async () => {
        const fingerprint = JSON.stringify(payload);
        if (requestKey.current?.fingerprint !== fingerprint) requestKey.current = { fingerprint, id: crypto.randomUUID() };
        await apiClient.post(`/orders/${orderId}/returns`, payload, { headers: { "Idempotency-Key": requestKey.current.id } });
        requestKey.current = null;
    });
    const advance = (request, input) => mutate(request._id, () => apiClient.patch(`/orders/${orderId}/returns/${request._id}`, input));

    return <section id="returns" ref={section} tabIndex={staff ? -1 : undefined} className="min-w-0 scroll-mt-24 space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Returns and exchanges</h2>
        {isPending && <p role="status" className="text-sm text-gray-600">Loading requests…</p>}
        {isError && <QueryError message="Could not load return requests." onRetry={refetch} />}
        {data && <>
            {data.requests.length === 0 && <p className="text-sm text-gray-600">No requests yet.</p>}
            {data.requests.map(request => {
                const item = data.items.find(item => item.id === request.itemId);
                return <article key={request._id} className="space-y-2 rounded-xl border border-gray-200 p-4">
                    <h3 className="font-semibold">{item?.name || "Order item"}{item?.variant ? ` · ${item.variant}` : ""} × {request.quantity}</h3>
                    <p className="text-sm capitalize text-primary-dark">{request.kind}{!request.progress && ` · ${returnStatusLabels[request.status]}`}</p>
                    <ReturnTimeline progress={request.progress} />
                    <p className="break-words text-sm text-gray-700">{request.reason}</p>
                    {!staff && request.status === "approved" && <p className="text-sm text-gray-700">
                        <Link to="/contact-us" className="font-semibold text-primary-dark underline">Contact Zada Pharmacy</Link> with your order number to arrange how to return the item.
                    </p>}
                    {request.decisionNote && <p className="break-words text-sm">Decision: {request.decisionNote}</p>}
                    {staff && request.disposition && <p className="text-sm capitalize">Inspection outcome: {request.disposition}</p>}
                    {request.refundAmount > 0 && <p className="text-sm">Refund amount approved: PKR {request.refundAmount.toFixed(2)}</p>}
                    {request.progress?.refundedAmount > 0 && <p className="text-sm">Amount refunded: PKR {request.progress.refundedAmount.toFixed(2)}</p>}
                    {staff && ["refund_pending", "partially_refunded"].includes(request.progress?.stage) &&
                        <a href="#refund-records" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark underline">Go to refund records</a>}
                    {request.replacementReference && <p className="break-words text-sm">Dispatch reference: {request.replacementReference}</p>}
                    {staff && !["completed", "rejected"].includes(request.status) && <StaffReturnActions key={request.status} request={request} busy={Boolean(pending[request._id])} advance={advance} />}
                    {pending[request._id] && <p role="status" className="text-sm">{pending[request._id]}</p>}
                    {errors[request._id] && <p role="alert" className="text-sm text-red-800">{errors[request._id]}</p>}
                </article>;
            })}
            {!staff && data.eligibleItems.length > 0 && <>
                <p className="text-sm text-gray-600">You can request a return or exchange for eligible items within 7 days of delivery.</p>
                <CustomerReturnForm items={data.eligibleItems} submit={submit} busy={Boolean(pending.create)} />
            </>}
            {!staff && data.eligibleItems.length === 0 && <p className="text-sm text-gray-600">No items are currently eligible for a new online request. <Link to="/contact-us" className="font-semibold text-primary-dark underline">Contact support</Link> if you need help.</p>}
            {errors.create && <p role="alert" className="text-sm text-red-800">{errors.create}</p>}
        </>}
    </section>;
}
