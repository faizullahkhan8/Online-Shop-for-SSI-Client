import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import apiClient from "../../api/apiClient";
import Button from "../../UI/Button";
import { QueryError, QueryLoading } from "../../UI/QueryState";
import { usePendingActions } from "../../hooks/usePendingActions";
import { refreshReturnQueries } from "../../hooks/useReturnUpdates";
import RefundRecordForm from "../../Components/RefundRecordForm";

export default function FinanceOrderPage() {
    const { id } = useParams();
    const userId = useSelector(state => state.auth.user?._id);
    const queryClient = useQueryClient();
    const queryKey = ["finance-order", userId, id];
    const { data: order, isPending, isError, refetch } = useQuery({
        queryKey,
        queryFn: async ({ signal }) => (await apiClient.get(`/orders/${id}`, { signal })).data.order,
    });
    const [reference, setReference] = useState("");
    const [error, setError] = useState("");
    const { pending, run } = usePendingActions();
    const busy = pending[id];
    const { hash } = useLocation();
    const refundSection = useRef(null);
    useEffect(() => {
        if (hash === "#returns" && !isPending) refundSection.current?.scrollIntoView();
    }, [hash, id, isPending]);

    const submit = (refundInput) => {
        const payment = !refundInput;
        return run(id, payment ? "Verifying payment…" : "Recording refund…", async () => {
            setError("");
            try {
                const { data } = payment
                    ? await apiClient.patch(`/orders/payment/${id}`, { ispaid: true, reference })
                    : await apiClient.post(`/orders/${id}/refunds`, refundInput);
                queryClient.setQueryData(queryKey, data.order);
                if (payment) void queryClient.invalidateQueries({ queryKey: ["orders", "list"] });
                else await refreshReturnQueries(queryClient, id);
                setReference("");
                return true;
            } catch (failure) {
                setError(failure.response?.data?.message || "Could not confirm the update. Check the order and try again.");
                if (!failure.response || failure.response.status === 409 || failure.response.status >= 500) void refetch();
                return false;
            }
        });
    };

    if (isPending) return <QueryLoading variant="order" label="Loading payment details…" />;
    if (isError && !order) return <QueryError message="Could not load payment details." onRetry={refetch} />;
    const outstanding = Math.max(0, Math.round(((order.refundDue || 0) -
        (order.refunds || []).reduce((sum, refund) => sum + refund.amount, 0)) * 100) / 100);
    const currency = order.currency || "PKR";
    const inputClass = "mt-1 block min-h-11 w-full rounded-xl border border-gray-300 px-3";

    return <div className="mx-auto max-w-3xl space-y-5">
        <Link to="/admin-dashboard/orders" className="text-sm font-semibold text-primary-dark underline">Back to orders</Link>
        <h1 className="text-2xl font-bold text-gray-900">Order #{order._id.slice(-8).toUpperCase()}</h1>
        <p role="status" className="sr-only">{busy}</p>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <section className="space-y-3 rounded-2xl border bg-white p-5">
            <h2 className="font-bold">Payment</h2>
            <p className="text-sm">{currency} {order.grandTotal.toFixed(2)} · {order.payment?.method || "COD"} · {order.payment?.ispaid ? "Verified" : "Unpaid"}</p>
            {order.payment?.reference && <p className="break-words text-sm">Reference {order.payment.reference}</p>}
            {!order.payment?.ispaid && order.status !== "cancelled" && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
                <label className="block text-sm">Payment reference (optional)
                    <input className={inputClass} maxLength={200} value={reference} disabled={Boolean(busy)} onChange={event => setReference(event.target.value)} />
                </label>
                <Button type="submit" loading={busy === "Verifying payment…"} disabled={Boolean(busy)}>{busy === "Verifying payment…" ? busy : "Verify payment"}</Button>
            </form>}
        </section>
        <section id="returns" ref={refundSection} className="scroll-mt-24 space-y-3 rounded-2xl border bg-white p-5">
            <h2 className="font-bold">Refunds</h2>
            <p className="text-sm">Outstanding {currency} {outstanding.toFixed(2)}</p>
            {(order.refunds || []).map(refund => <p className="break-words text-sm" key={refund._id}>{currency} {refund.amount.toFixed(2)} · {refund.reference}</p>)}
            <RefundRecordForm key={id} tracking={order.refundTracking} currency={currency} busy={Boolean(busy)}
                loading={busy === "Recording refund…"} onRecord={submit} />
        </section>
    </div>;
}
