import { useSelector } from "react-redux";
import { getImageUrl } from "../../utils/imageHelper";
import { PageLoading } from "../../Components/UI/PageLoading";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import {
    useGetOrderById,
    useMarkOrderViewed,
    useUpdateOrderStatus,
    useUpdatePaymentStatus,
    useDeleteOrder,
    useCancelOrderItem,
    useCancelOrder,
    useRecordRefund,
} from "../../api/hooks/orders.api.js";
import {
    ArrowLeft,
    Package,
    User,
    MapPin,
    Calendar,
    History,
    ChevronDown,
    RotateCcw,
    Trash2,
    ShieldCheck,
    Truck,
    XCircle,
} from "lucide-react";
import CancellationModal from "../../Components/CancellationModal.jsx";
import Button from "../../UI/Button";
import OrderReturns from "../../Components/OrderReturns";
import RefundRecordForm from "../../Components/RefundRecordForm";
import { usePendingActions } from "../../hooks/usePendingActions";

const OrderDetails = () => {
    const { id } = useParams();
    const orderId = id;
    const navigate = useNavigate();

    const { data: orderData, loading, error } = useGetOrderById(orderId);
    const { markOrderViewed } = useMarkOrderViewed();
    const canMarkViewed = useSelector(state => state.auth.user?.role === "admin");
    const attemptedView = useRef(null);
    useEffect(() => {
        if (!orderData?.order || orderData.order.isViewed || attemptedView.current === orderId) return;
        if (canMarkViewed && window.location.pathname.startsWith("/admin-dashboard/")) {
            attemptedView.current = orderId;
            void markOrderViewed(orderId);
        }
    }, [canMarkViewed, markOrderViewed, orderData, orderId]);
    const order = orderData?.order || null;

    const { cancelOrder } = useCancelOrder();
    const { updateOrderStatus } = useUpdateOrderStatus();
    const { updatePaymentStatus } = useUpdatePaymentStatus();
    const { deleteOrder } = useDeleteOrder();
    const { cancelOrderItem } = useCancelOrderItem();

    const { recordRefund } = useRecordRefund();
    const { pending, run } = usePendingActions();
    const action = pending[orderId];
    const [actionError, setActionError] = useState(null);
    const runOrderAction = (label, task, showError = true) => run(orderId, label, async () => {
        setActionError(null);
        const result = await task();
        if (!result?.success && showError) setActionError({ orderId, message: "Update could not be confirmed. Check the current order before trying again." });
        return result;
    });
    const [paymentReference, setPaymentReference] = useState("");
    const [orderCancelModal, setOrderCancelModal] = useState(false);

    const [cancelModal, setCancelModal] = useState({
        isOpen: false,
        itemId: null,
    });

    const handleStatusUpdate = async (newStatus) => {
        if (!orderId || newStatus !== nextStatus) return;
        await runOrderAction("Updating status…", () => updateOrderStatus({ orderId, status: newStatus }));
    };

    const handlePaymentVerify = async () => {
        if (!orderId) return;
        await runOrderAction("Verifying payment…", () => updatePaymentStatus({ orderId, ispaid: true, reference: paymentReference }));
    };

    const handleDelete = async () => {
        const res = await runOrderAction("Deleting…", () => deleteOrder(orderId));
        if (res?.success) navigate(-1);
    };

    // cancel item
    const handleOpenItemCancelModal = (itemId) => {
        setCancelModal({ isOpen: true, itemId });
    };

    const handleCancelOrder = async (reason) => {
        const result = await runOrderAction("Cancelling order…", () => cancelOrder({ orderId, reason }), false);
        if (result?.success) setOrderCancelModal(false);
        return result;
    };

    const handleCancelItemConfirm = async (reason) => {
        const result = await runOrderAction("Cancelling item…", () => cancelOrderItem({
            orderId,
            itemId: cancelModal.itemId,
            reason,
        }), false);
        if (result?.success) setCancelModal({ isOpen: false, itemId: null });
        return result;
    };



    if (loading) return <PageLoading variant="order" />;

    if (!order || error?.response?.status === 404) {
        return <p role="alert" className="p-6 text-red-700">Unable to load this order. Return to the orders list and try again.</p>;
    }
    const nextStatus = { pending: "shipped", shipped: "delivered" }[order.status];
    const canVerifyPayment = !order.payment?.ispaid && order.status !== "cancelled";
    const paymentStatus = order.payment?.ispaid ? "Verified" : order.status === "cancelled" ? "Unpaid" : "Pending";
    const placedDate = new Date(order.createdAt);
    const hasPlacedDate = Number.isFinite(placedDate.getTime());
    const grandTotalText = `${order.currency || "PKR"} ${Number(order.grandTotal ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const itemsSubtotal = order.items.reduce((sum, item) => {
        if (item.status === "cancelled") return sum;
        return sum + (item.totalAmount || item.quantity * item.price);
    }, 0);
    const refundOutstanding = Math.max(0, Math.round(((order.refundDue || 0) - (order.refunds || []).reduce((sum, item) => sum + item.amount, 0)) * 100) / 100);
    const taxAmount = Number(order.taxAmount) || 0;
    const shippingFee = Number(order.shippingFee) || 0;

    const getStatusColor = (status) => {
        switch (status?.toLowerCase()) {
            case "delivered":
                return "bg-green-100 text-green-700 border-green-200";
            case "shipped":
                return "bg-primary-light text-primary-dark border-primary-light";
            case "pending":
                return "bg-amber-100 text-amber-700 border-amber-200";
            case "cancelled":
                return "bg-red-100 text-red-700 border-red-200";
            default:
                return "bg-gray-100 text-gray-700 border-gray-200";
        }
    };

    return (
        <div className="space-y-6">
            {/* seperate item cancellation */}
            <CancellationModal
                isOpen={cancelModal.isOpen}
                onClose={() => setCancelModal({ isOpen: false, itemId: null })}
                onConfirm={handleCancelItemConfirm}
                loading={action === "Cancelling item…"}
                title="Cancel Item"
                description="Are you sure you want to cancel this item? Stock will be restored and the order total will be adjusted."
            />
            {/* cancel order itself */}
            <CancellationModal
                isOpen={orderCancelModal}
                onClose={() => setOrderCancelModal(false)}
                onConfirm={handleCancelOrder}
                loading={action === "Cancelling order…"}
                title="Cancel Order"
                description="Are you sure you want to cancel the entire order? All non-cancelled items will be cancelled and stock will be restored."
            />
            <p role="status" className="sr-only">{action}</p>
            {(actionError?.orderId === orderId || error) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {actionError?.message || "Could not refresh the order. Showing the last loaded details."}
            </p>}

            <header className="space-y-3">
                <Link to="/admin-dashboard/orders" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-primary-dark hover:bg-primary-pale focus-visible:outline-2 focus-visible:outline-primary-dark">
                    <ArrowLeft size={17} aria-hidden="true" /> Back to Orders
                </Link>
                <div className="grid min-w-0 gap-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                    <div className="min-w-0 space-y-3">
                        <div>
                            <h1 className="break-words font-display text-2xl font-semibold text-gray-900 sm:text-3xl">Order #{order._id.slice(-8).toUpperCase()}</h1>
                            {hasPlacedDate && <p className="mt-1 flex items-center gap-2 text-sm text-gray-600">
                                <Calendar size={15} className="shrink-0" aria-hidden="true" />
                                <time dateTime={placedDate.toISOString()}>Placed {placedDate.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</time>
                            </p>}
                        </div>
                        <div className="flex flex-wrap gap-2 text-xs font-semibold">
                            <span className={`rounded-lg border px-2.5 py-1.5 ${getStatusColor(order.status)}`}>Delivery · <span className="capitalize">{order.status}</span></span>
                            <span className={`rounded-lg border px-2.5 py-1.5 ${order.payment?.ispaid ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                                Payment {paymentStatus.toLowerCase()} · {order.payment?.method || "COD"}
                            </span>
                        </div>
                        {order.status === "cancelled" && order.cancellationReason && <p className="break-words text-sm text-red-700">Cancellation reason: {order.cancellationReason}</p>}
                    </div>
                    <div className="border-t border-gray-200 pt-3 md:border-t-0 md:border-l md:pt-0 md:pl-6 md:text-right">
                        <p className="text-sm font-medium text-gray-600">Grand total</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-primary-dark">{grandTotalText}</p>
                    </div>
                </div>
            </header>

            <section aria-label="Order actions" className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
                <div className="flex min-w-0 flex-wrap items-start gap-2">
                    {nextStatus && <Button className="w-full min-w-36 sm:w-auto" disabled={Boolean(action)} loading={action === "Updating status…"}
                        onClick={() => handleStatusUpdate(nextStatus)}>
                        {action === "Updating status…" ? "Updating…" : `Mark as ${nextStatus}`}
                    </Button>}
                    {order.status === "delivered" && <Link to="#returns" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-primary-light px-3 text-sm font-semibold text-primary-dark hover:bg-primary-pale focus-visible:outline-2 focus-visible:outline-primary-dark">
                        <RotateCcw size={16} className="shrink-0" aria-hidden="true" /> Returns and exchanges
                    </Link>}
                    <details className="group min-w-0 rounded-xl border border-gray-200" onKeyDown={event => {
                        if (event.key !== "Escape" || !event.currentTarget.open) return;
                        event.preventDefault();
                        event.currentTarget.open = false;
                        event.currentTarget.querySelector("summary")?.focus();
                    }}>
                        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-primary-dark [&::-webkit-details-marker]:hidden">
                            More actions <ChevronDown size={16} className="group-open:rotate-180" aria-hidden="true" />
                        </summary>
                        <div className="flex flex-col gap-1 border-t border-gray-200 p-2">
                            {order.status === "pending" && <Button variant="ghost" className="justify-start !text-red-700" disabled={Boolean(action)} onClick={() => setOrderCancelModal(true)}>
                                <XCircle size={16} aria-hidden="true" />
                                Cancel Order
                            </Button>}
                            <Button variant="ghost" className="justify-start !text-red-700" disabled={Boolean(action)} loading={action === "Deleting…"} onClick={handleDelete}>
                                {action !== "Deleting…" && <Trash2 size={16} aria-hidden="true" />}
                                {action === "Deleting…" ? "Deleting…" : "Delete"}
                            </Button>
                        </div>
                    </details>
                </div>
            </section>

            <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3">
                {/* Main Content */}
                <div className="min-w-0 space-y-6 lg:col-span-2">
                    {/* Order Items */}
                    <section className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
                        <div className="p-5 border-b border-gray-200 flex items-center justify-between">
                            <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                                <Package size={16} className="text-primary" />
                                Order Items
                            </h2>
                            <span className="text-sm font-medium text-gray-600">
                                {order.items.length}{" "}
                                {order.items.length === 1 ? "item" : "items"}
                            </span>
                        </div>

                        <div role="region" aria-label="OrderDetails table" tabIndex={0} className="overflow-x-auto">
                            <table className="w-full min-w-[34rem] text-left">
                                <thead className="bg-gray-50">
                                    <tr>
                                        <th className="px-5 py-3 text-xs font-semibold text-gray-700">
                                            Product
                                        </th>
                                        <th className="px-5 py-3 text-center text-xs font-semibold text-gray-700">
                                            Quantity
                                        </th>
                                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-700">
                                            Price
                                        </th>
                                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-700">
                                            Total
                                        </th>
                                        <th className="px-5 py-3 text-right text-xs font-semibold text-gray-700">
                                            Actions
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {order.items.map((item, index) => (
                                        <tr
                                            key={index}
                                            className={`${item.status === "cancelled" ? "bg-red-50/30" : "hover:bg-gray-50"} transition-colors`}
                                        >
                                            <td className="px-5 py-4">
                                                <div className="flex items-start gap-3">
                                                    <img
                                                        src={getImageUrl(item.image || item.product?.image)}
                                                        className={`w-12 h-12 object-cover rounded-lg border border-gray-200 ${
                                                            item.status ===
                                                            "cancelled"
                                                                ? "grayscale opacity-50"
                                                                : ""
                                                        }`}
                                                        alt={item.name || item.product?.name || "Historical product"}
                                                    />

                                                    <div className="flex-1">
                                                        {/* Product name + status */}
                                                        <div className="flex items-center gap-2">
                                                            <p
                                                                className={`text-sm font-medium ${
                                                                    item.status ===
                                                                    "cancelled"
                                                                        ? "line-through text-gray-400"
                                                                        : "text-gray-900"
                                                                }`}
                                                            >
                                                                {
                                                                    item.name || item.product
                                                                        ?.name || "Historical product"
                                                                }
                                                            </p>

                                                            {item.variantName && (
                                                                <span className="inline-flex rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary-dark">
                                                                    {item.variantName}
                                                                    {item.variantSku ? ` · ${item.variantSku}` : ""}
                                                                </span>
                                                            )}

                                                            {item.status ===
                                                                "cancelled" && (
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                                                                    <XCircle
                                                                        size={
                                                                            12
                                                                        }
                                                                    />
                                                                    Cancelled
                                                                </span>
                                                            )}
                                                        </div>

                                                        {/* Cancellation meta */}
                                                        {item.status ===
                                                            "cancelled" && (
                                                            <div className="mt-1 space-y-0.5">
                                                                {item.cancellationReason && (
                                                                    <p className="text-xs text-gray-500">
                                                                        <span className="font-medium text-gray-600">
                                                                            Reason:
                                                                        </span>{" "}
                                                                        {
                                                                            item.cancellationReason
                                                                        }
                                                                    </p>
                                                                )}

                                                                {item
                                                                    .cancelledBy
                                                                    ?.name && (
                                                                    <p className="text-xs text-gray-500">
                                                                        <span className="font-medium text-gray-600">
                                                                            Cancelled
                                                                            by:
                                                                        </span>{" "}
                                                                        {
                                                                            item
                                                                                .cancelledBy
                                                                                .name
                                                                        }
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-5 py-4 text-center self-start">
                                                <span
                                                    className={`text-sm font-medium text-gray-900 ${item.status === "cancelled" ? "line-through text-gray-400" : ""}`}
                                                >
                                                    {item.quantity}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-right text-sm text-gray-600">
                                                Rs {item.price.toLocaleString()}
                                            </td>
                                            <td className="px-5 py-4 text-right">
                                                <span
                                                    className={`text-sm font-semibold text-gray-900 ${item.status === "cancelled" ? "line-through text-gray-400" : ""}`}
                                                >
                                                    Rs{" "}
                                                    {(
                                                        item.quantity *
                                                        item.price
                                                    ).toLocaleString()}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-right">
                                                {item.status !== "cancelled" &&
                                                    order.status ===
                                                        "pending" && (
                                                        <button
                                                            disabled={Boolean(action)}
                                                            onClick={() =>
                                                                handleOpenItemCancelModal(
                                                                    item._id,
                                                                )
                                                            }
                                                            className="text-xs font-medium text-red-600 hover:text-red-700 hover:underline transition-colors"
                                                        >
                                                            Cancel
                                                        </button>
                                                    )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Order totals */}
                        <div className="p-5 bg-gray-50 border-t border-gray-200">
                            <div className="space-y-2 sm:ml-auto sm:max-w-xs">
                                <div className="flex justify-between text-sm text-gray-600">
                                    <span>Subtotal</span>
                                    <span className="font-medium">Rs {itemsSubtotal.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between text-sm text-gray-600">
                                    <span>Tax</span>
                                    <span className="font-medium">Rs {taxAmount.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between text-sm text-gray-600">
                                    <span>Shipping</span>
                                    <span className="font-medium">Rs {shippingFee.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between gap-3 border-t border-gray-200 pt-2">
                                    <span className="text-sm font-semibold text-gray-900">Grand Total</span>
                                    <span className="text-right text-lg font-bold text-primary">{grandTotalText}</span>
                                </div>
                            </div>
                        </div>
                    </section>
                </div>

                {/* Sidebar */}
                <aside className="min-w-0 space-y-6">
                    {/* Customer Info */}
                    <section className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
                        <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
                            <User size={16} className="text-primary" />
                            Customer
                        </h2>
                        <div className="flex items-center gap-3">
                            <div className="size-10 shrink-0 rounded-lg bg-primary-light flex items-center justify-center text-primary font-semibold text-sm">
                                {order.recipient?.name?.[0]?.toUpperCase() ||
                                    "G"}
                            </div>
                            <div className="min-w-0 [overflow-wrap:anywhere]">
                                <p className="text-sm font-medium text-gray-900">
                                    {order.recipient?.name || "Guest"}
                                </p>
                                <p className="text-xs text-gray-500">
                                    {order.recipient?.phone}
                                </p>
                                {order.userId?.email && (
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        {order.userId.email}
                                    </p>
                                )}
                            </div>
                        </div>
                    </section>

                    <section aria-labelledby="order-payment-heading" className="min-w-0 space-y-4 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
                        <h2 id="order-payment-heading" className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                            <ShieldCheck size={16} className="shrink-0 text-primary" aria-hidden="true" /> Payment
                        </h2>
                        <dl className="space-y-2 text-sm">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <dt className="text-gray-600">Status</dt>
                                <dd className={`rounded-lg border px-2 py-1 text-xs font-semibold ${order.payment?.ispaid ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                                    {paymentStatus}
                                </dd>
                            </div>
                            <div className="flex flex-wrap justify-between gap-2">
                                <dt className="text-gray-600">Method</dt>
                                <dd className="font-medium text-gray-900">{order.payment?.method || "COD"}</dd>
                            </div>
                            {order.payment?.reference && <div>
                                <dt className="text-gray-600">Transaction reference</dt>
                                <dd className="mt-0.5 font-medium text-gray-900 [overflow-wrap:anywhere]">{order.payment.reference}</dd>
                            </div>}
                        </dl>
                        {canVerifyPayment && <form aria-label="Verify payment" className="grid min-w-0 gap-3 border-t border-gray-200 pt-4" onSubmit={event => {
                            event.preventDefault();
                            return handlePaymentVerify();
                        }}>
                            <label className="min-w-0 text-sm font-medium text-gray-700">Payment reference <span className="font-normal text-gray-600">(optional)</span>
                                <input value={paymentReference} disabled={Boolean(action)} maxLength={200} onChange={event => setPaymentReference(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-gray-300 px-3 text-base focus-visible:outline-2 focus-visible:outline-primary-dark sm:text-sm" />
                            </label>
                            <Button type="submit" variant="outline" className="w-full" disabled={Boolean(action)} loading={action === "Verifying payment…"}>
                                {action !== "Verifying payment…" && <ShieldCheck size={16} aria-hidden="true" />}
                                {action === "Verifying payment…" ? "Verifying…" : "Verify Payment"}
                            </Button>
                        </form>}
                    </section>

                    {order.status === "delivered" && <OrderReturns key={orderId} orderId={orderId} staff />}

                    {(order.refundDue > 0) && (
                        <section id="refund-records" tabIndex={-1} className="scroll-mt-24 bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
                            <h2 className="text-sm font-semibold">Refund records</h2>
                            <p className="text-sm my-2">Outstanding: Rs. {refundOutstanding.toFixed(2)}</p>
                            {(order.refunds || []).map(refund => <p key={refund._id} className="text-xs mb-2">Rs. {refund.amount.toFixed(2)} — {refund.reference}</p>)}
                            <RefundRecordForm key={orderId} tracking={orderData.refundTracking} currency={order.currency}
                                requests={order.returnRequests} items={order.items} busy={Boolean(action)} loading={action === "Recording refund…"}
                                onRecord={async input => Boolean((await runOrderAction("Recording refund…", () => recordRefund({ orderId, ...input })))?.success)} />
                        </section>
                    )}

                    {/* Shipping Info */}
                    <section className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
                        <h2 className="text-sm font-semibold text-gray-900 mb-4 flex items-center gap-2">
                            <Truck size={16} className="text-primary" />
                            Shipping
                        </h2>
                        <div className="flex gap-3 mb-4">
                            <div className="mt-0.5">
                                <MapPin size={16} className="text-gray-400" />
                            </div>
                            <div>
                                <p className="text-xs font-medium text-gray-900 mb-1">
                                    Delivery Address
                                </p>
                                <p className="text-sm text-gray-600 leading-relaxed [overflow-wrap:anywhere]">
                                    {order.recipient.street}
                                    {order.recipient.addressLine2 &&
                                        `, ${order.recipient.addressLine2}`}
                                    <br />
                                    {order.recipient.city}
                                    {order.recipient.state &&
                                        `, ${order.recipient.state}`}
                                    {order.recipient.postalCode &&
                                        ` ${order.recipient.postalCode}`}
                                    {order.recipient.country &&
                                        `, ${order.recipient.country}`}
                                </p>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2 border border-gray-200">
                                <span className="text-xs font-medium text-gray-600">
                                    Shipping Method
                                </span>
                                <span className="text-xs font-semibold text-gray-900">
                                    {order.shippingMethod
                                        ? order.shippingMethod
                                              .charAt(0)
                                              .toUpperCase() +
                                          order.shippingMethod.slice(1)
                                        : "Standard"}
                                </span>
                            </div>
                        </div>
                    </section>
                    <section aria-labelledby="order-history-heading" className="min-w-0 space-y-3 rounded-lg border border-gray-200 bg-white p-5 shadow-sm [overflow-wrap:anywhere]">
                        <h2 id="order-history-heading" className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                            <History size={16} className="shrink-0 text-primary" aria-hidden="true" /> Payment and order history
                        </h2>
                        {order.originalGrandTotal != null && <p className="text-sm">Original accepted total: {order.currency || "PKR"} {order.originalGrandTotal.toFixed(2)}</p>}
                        {order.items?.some(item => ["legacy_catalog", "unavailable"].includes(item.snapshotSource)) && <p className="text-sm text-amber-800">Some historical product details were reconstructed from the current catalog; original names are unavailable.</p>}
                        {order.legacyPaymentProvenanceUnknown && <p className="text-sm text-amber-800">Original payment confirmation details are unavailable for this historical order.</p>}
                        {order.payment?.reference && <p className="text-sm">
                            Receipt: {order.payment.reference} · {order.payment.paidAt ? new Date(order.payment.paidAt).toLocaleString() : "Historical payment time unavailable"}
                        </p>}
                        {order.history?.length > 0 && <ul className="divide-y divide-gray-100 text-sm text-gray-600">
                            {order.history.map((event, index) => <li key={event._id || index} className="py-2 first:pt-0 last:pb-0">
                                {event.action} · {event.at ? new Date(event.at).toLocaleString() : "Unknown time"}
                                {event.reference ? ` · ${event.reference}` : ""}{event.reason ? ` · ${event.reason}` : ""}
                            </li>)}
                        </ul>}
                    </section>
                </aside>
            </div>
        </div>
    );
};

export default OrderDetails;
