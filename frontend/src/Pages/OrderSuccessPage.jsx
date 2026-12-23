import { PageLoading } from "../Components/UI/PageLoading";
import { useEffect } from "react";
import { useLocation, useNavigate, Link, useParams } from "react-router-dom";
import { useGetOrderById } from "../api/hooks/orders.api";
import {
    CheckCircle2,
    Truck,
    PackageCheck,
    ArrowRight,
    MapPin,
    CreditCard,
    Receipt,
    ShoppingBag,
    CircleAlert
} from "lucide-react";
import Button from "../UI/Button";
import { getImageUrl, handleImageError } from "../utils/imageHelper";
import { orderReceipt } from "../utils/orderReceipt";
import OrderReceiptActions from "../Components/OrderReceiptActions";
import OrderReturns from "../Components/OrderReturns";

const OrderSuccessPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { orderId: historyOrderId } = useParams();
    const orderId = historyOrderId || location.state?.orderId;
    const { data, loading, error } = useGetOrderById(orderId);
    const order = data?.order || null;

    useEffect(() => {
        if (!orderId) {
            navigate("/orders");
        }
    }, [orderId, navigate]);

    if (loading) return <PageLoading variant="order" />;

    if (error || !order) return <p role="alert" className="p-8">Could not load the order. <Link to="/orders">View your orders</Link></p>;

    const receipt = orderReceipt(order);
    const orderTotal = receipt.totals.find(([label]) => label === "Order total")[1];

    return (
        <div className="min-h-screen bg-[#FAFBF9] py-6 font-sans sm:py-12">
            <div className="site-shell">
                <div className="max-w-3xl mx-auto">

                    {/* Header Card */}
                    <div className="relative overflow-hidden rounded-t-3xl border border-gray-200 bg-white px-5 py-7 text-center sm:p-9">
                        <div className="absolute inset-x-0 top-0 h-2 bg-gradient-to-r from-primary-light via-primary to-primary-dark" />

                        <div className="mb-4 inline-flex size-14 items-center justify-center rounded-full bg-primary-pale/40 text-primary-dark">
                            {receipt.cancelled ? <CircleAlert size={28} aria-hidden="true" /> : <CheckCircle2 size={28} aria-hidden="true" />}
                        </div>

                        <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 tracking-tight mb-3">
                                {historyOrderId ? "Order details" : receipt.cancelled ? "Order cancelled" : "Order received"}
                        </h1>
                        <p className="mx-auto mb-5 max-w-md text-sm text-gray-600 sm:text-base">
                            {historyOrderId || receipt.cancelled ? "You can keep a copy of this order for your records." : "Thank you for shopping with Zada Pharmacy. You can check progress in your order history."}
                        </p>

                        <div className="flex flex-wrap items-center justify-center gap-4">
                            <span className="px-4 py-2 bg-gray-50 text-gray-700 rounded-xl font-bold text-sm border border-gray-200">
                                Order #{receipt.reference}
                            </span>
                            <span className={`rounded-xl border px-4 py-2 text-sm font-bold ${receipt.paid ? "border-green-200 bg-green-50 text-green-800" : "border-gray-200 bg-gray-50 text-gray-800"}`}>
                                {receipt.paymentStatus}
                            </span>
                        </div>
                    </div>
                    {/* Order Details Body */}
                    <div className="rounded-b-3xl border-x border-b border-gray-200 bg-white p-4 shadow-sm sm:p-8">

                        {/* Status Grid */}
                        <div className="mb-6 grid grid-cols-2 gap-3 border-b border-gray-100 pb-6 md:grid-cols-4">
                            <InfoTile icon={<Truck size={20} />} label="Delivery method" value={receipt.delivery} />
                            <InfoTile icon={<CreditCard size={20} />} label="Payment method" value={receipt.method} />
                            <InfoTile icon={<PackageCheck size={20} />} label="Order status" value={receipt.status} highlight />
                            <InfoTile icon={<Receipt size={20} />} label="Order total" value={orderTotal} />
                        </div>

                        <div className="mb-6 grid grid-cols-1 gap-6 md:grid-cols-2">
                            {/* Delivery Information */}
                            <div className="flex flex-col h-full">
                                <h3 className="text-base font-bold text-gray-900 uppercase tracking-widest mb-6 flex items-center gap-2">
                                    <MapPin className="text-primary" size={18} />
                                    {receipt.pickup ? "Pickup details" : "Delivery address"}
                                </h3>
                                <div className="bg-gray-50/80 p-6 rounded-2xl border border-gray-100 flex-1">
                                    <p className="mb-2 break-words text-lg font-bold text-gray-900">{receipt.recipient}</p>
                                    {receipt.pickup ? <p className="text-gray-600">Collect your order at Zada Pharmacy.</p>
                                        : receipt.address.map((line, index) => <p className="break-words leading-relaxed text-gray-600" key={index}>{line}</p>)}
                                </div>
                            </div>

                            {/* Order Summary */}
                            <div className="flex flex-col h-full">
                                <h3 className="text-base font-bold text-gray-900 uppercase tracking-widest mb-6 flex items-center gap-2">
                                    <ShoppingBag className="text-primary" size={18} />
                                    Order Summary
                                </h3>
                                <div className="flex-1 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-6">
                                    <div className="space-y-4 mb-6">
                                        {receipt.lines.map((line, index) => (
                                            <div key={line.id || index} className="flex items-center gap-2.5 sm:gap-3">
                                                <div className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-gray-100 bg-gray-50 p-1 sm:size-14">
                                                    <img
                                                        src={getImageUrl(order.items[index].image || order.items[index].product?.image)}
                                                        alt=""
                                                        className="w-full h-full object-contain mix-blend-multiply"
                                                        onError={(e) => handleImageError(e, "product")}
                                                    />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="break-words text-sm font-bold text-gray-900">{line.name}</p>
                                                    {line.variant && <p className="break-words text-xs text-gray-600">{line.variant}</p>}
                                                    <p className="mt-0.5 text-xs text-gray-600">Qty {line.quantity}{line.cancelled && " · Cancelled"}</p>
                                                </div>
                                                <div className="flex items-center">
                                                    <span className="text-sm font-bold text-gray-900">
                                                        {line.total}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="pt-4 border-t border-gray-100 space-y-3">
                                        {receipt.totals.map(([label, value]) => (
                                            <div key={label} className={`flex justify-between gap-2 text-sm ${label === "Order total" ? "border-t border-gray-100 pt-3 font-bold text-gray-900" : "text-gray-700"}`}>
                                                <span>{label}</span><span className="shrink-0 tabular-nums">{value}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <OrderReceiptActions receipt={receipt} />
                        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                            <Link to="/orders">
                                <Button className="w-full sm:w-auto !px-8 !py-3.5 !rounded-xl !text-sm !font-bold flex items-center justify-center gap-2">
                                    View Order History
                                    <ArrowRight size={18} />
                                </Button>
                            </Link>
                            <Link to="/">
                                <Button variant="outline" className="w-full sm:w-auto !px-8 !py-3.5 !rounded-xl !text-sm !font-bold bg-white text-gray-700 hover:bg-gray-50 border-gray-200">
                                    Continue Shopping
                                </Button>
                            </Link>
                        </div>

                    </div>
                    {historyOrderId && order.status === "delivered" && <div className="mt-5"><OrderReturns key={orderId} orderId={orderId} /></div>}
                </div>
            </div>
        </div>
    );
};

const InfoTile = ({ label, value, icon, highlight = false }) => (
    <div className="flex flex-col items-center justify-center text-center">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 ${highlight ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-500'}`}>
            {icon}
        </div>
        <span className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-0.5">
            {label}
        </span>
        <span className={`text-sm font-bold ${highlight ? "text-primary" : "text-gray-900"}`}>
            {value}
        </span>
    </div>
);

export default OrderSuccessPage;
