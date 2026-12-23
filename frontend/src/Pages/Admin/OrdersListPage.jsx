import Pagination from "../../Components/Pagination.jsx";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { useState, useEffect } from "react";
import { useGetAllOrder, useMarkOrderViewed } from "../../api/hooks/orders.api.js";
import { Eye, Package, Loader2, CreditCard, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { useSocket, SOCKET_EVENTS } from "../../context/SocketContext";
import { useSelector } from "react-redux";
import { ReturnBadge } from "../../Components/ReturnProgress";

import { useQueryClient } from "@tanstack/react-query";

const OrdersList = () => {
    const queryClient = useQueryClient();
    const [page, setPage] = useState(1);
    const [status, setStatus] = useState("");
    const isFinance = useSelector(state => state.auth.user?.role === "finance");
    const { data, loading, error: queryError, refetch } = useGetAllOrder({ page, status });
    const orders = data?.orders || [];
    const { markOrderViewed } = useMarkOrderViewed();
    const { socket } = useSocket();

    useEffect(() => {
        if (!socket) return;
        const refresh = () => queryClient.invalidateQueries({ queryKey: ["orders", "list"] });
        socket.on(SOCKET_EVENTS.ORDER_NEW, refresh);
        socket.on(SOCKET_EVENTS.ORDER_STATUS_UPDATED, refresh);
        return () => {
            socket.off(SOCKET_EVENTS.ORDER_NEW, refresh);
            socket.off(SOCKET_EVENTS.ORDER_STATUS_UPDATED, refresh);
        };
    }, [socket, queryClient]);

    const getStatusStyles = (status) => {
        switch (status?.toLowerCase()) {
            case "delivered":
                return "bg-green-50 text-green-700 border-green-200";
            case "shipped":
                return "bg-primary-pale text-primary-dark border-primary-light";
            case "cancelled":
                return "bg-red-50 text-red-700 border-red-200";
            case "pending":
                return "bg-amber-50 text-amber-700 border-amber-200";
            case "processing":
                return "bg-purple-50 text-purple-700 border-purple-200";
            default:
                return "bg-gray-50 text-gray-600 border-gray-200";
        }
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-display text-gray-900">Orders</h2>
                    <p className="text-sm text-gray-500 mt-1">
                        {data?.pagination && `${data.pagination.total} matching orders`}
                    </p>
                </div>
                <label className="grid gap-1 text-sm font-semibold text-gray-700">
                    Order status
                    <select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }} className="min-h-11 rounded-xl border border-gray-300 bg-white px-3">
                        <option value="">All statuses</option>
                        <option value="pending">Pending</option>
                        <option value="shipped">Shipped</option>
                        <option value="delivered">Delivered</option>
                        <option value="cancelled">Cancelled</option>
                    </select>
                </label>
            </header>

            {queryError && <QueryError onRetry={refetch} />}
            {loading && <PageLoading variant="table" />}
            {/* Table */}
            {data && <div role="region" aria-label="Orders table" tabIndex={0} className="bg-white rounded-2xl border border-gray-200 shadow-sm transition-colors duration-200 overflow-hidden overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead className="bg-gray-50 sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Order ID
                            </th>
                            {!isFinance && <th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-700 border-b border-gray-200 min-w-[180px]">
                                Customer
                            </th>}
                            <th className="px-4 py-3.5 text-right text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Total
                            </th>
                            {!isFinance && <><th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-700 border-b border-gray-200 min-w-[200px]">
                                Shipping Address
                            </th>
                            <th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Shipping
                            </th></>}
                            <th className="px-4 py-3.5 text-center text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Payment
                            </th>
                            <th className="px-4 py-3.5 text-center text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Method
                            </th>
                            <th className="px-4 py-3.5 text-center text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Status
                            </th>
                            <th className="px-4 py-3.5 text-right text-xs font-semibold text-gray-700 border-b border-gray-200 whitespace-nowrap">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {orders?.length > 0 ? (
                            orders.map((order) => (
                                <tr
                                    key={order._id}
                                    className="hover:bg-gray-50 transition-colors group"
                                >
                                    <td className="px-4 py-3.5 relative">
                                        <div className="flex items-center gap-2.5">
                                            {!isFinance && !order.isViewed && (
                                                <span className="w-2.5 h-2.5 rounded-full bg-red-500 ring-4 ring-red-100 shrink-0 animate-pulse" title="New / Unread Order" />
                                            )}
                                            <span className="text-sm font-mono font-medium text-gray-600 group-hover:text-primary transition-colors">
                                                #{order._id.slice(-8).toUpperCase()}
                                            </span>
                                        </div>
                                        {order.returnSummary && <div className="lg:hidden">
                                            <ReturnBadge summary={order.returnSummary} to={`/admin-dashboard/orders/${order._id}#returns`} />
                                        </div>}
                                    </td>
                                    {!isFinance && <td className="px-4 py-3.5">
                                        <p className="text-sm font-medium text-gray-900">
                                            {order.recipient?.name ||
                                                "Anonymous"}
                                        </p>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            {order.recipient?.phone}
                                        </p>
                                    </td>}
                                    <td className="px-4 py-3.5 text-right">
                                        <span className="text-sm font-semibold text-gray-900 whitespace-nowrap tabular-nums">
                                            Rs{" "}
                                            {order.grandTotal?.toLocaleString()}
                                        </span>
                                    </td>
                                    {!isFinance && <><td className="px-4 py-3.5">
                                        <p className="text-sm text-gray-700 truncate max-w-[200px]">
                                            {order.recipient?.street}
                                        </p>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            {order.recipient?.city}
                                        </p>
                                    </td>
                                    <td className="px-4 py-3.5">
                                        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                                            <Truck
                                                size={14}
                                                className="text-primary"
                                            />
                                            {order.shippingMethod
                                                ? order.shippingMethod
                                                      .charAt(0)
                                                      .toUpperCase() +
                                                  order.shippingMethod.slice(1)
                                                : "Standard"}
                                        </div>
                                    </td></>}
                                    <td className="px-4 py-3.5 text-center">
                                        <div
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${
                                                order.payment?.ispaid
                                                    ? "bg-green-50 text-green-700 border-green-200"
                                                    : "bg-red-50 text-red-700 border-red-200"
                                            }`}
                                        >
                                            <div
                                                className={`w-1.5 h-1.5 rounded-full ${
                                                    order.payment?.ispaid
                                                        ? "bg-green-500"
                                                        : "bg-red-500"
                                                }`}
                                            />
                                            {order.payment?.ispaid
                                                ? "Paid"
                                                : "Unpaid"}
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5 text-center">
                                        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                                            <CreditCard
                                                size={14}
                                                className="text-primary"
                                            />
                                            {order.payment?.method || "COD"}
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5 text-center">
                                        <span
                                            className={`inline-block px-2.5 py-1 text-xs font-semibold rounded-md border ${getStatusStyles(order.status)}`}
                                        >
                                            {order.status
                                                .charAt(0)
                                                .toUpperCase() +
                                                order.status.slice(1)}
                                        </span>
                                        {order.returnSummary && <div className="hidden lg:block">
                                            <ReturnBadge summary={order.returnSummary} to={`/admin-dashboard/orders/${order._id}#returns`} />
                                        </div>}
                                    </td>
                                    <td className="px-4 py-3.5 text-right relative">
                                        <Link
                                            to={`/admin-dashboard/orders/${order._id}`}
                                            onClick={isFinance ? undefined : () => markOrderViewed(order._id)}
                                            className="p-1.5 rounded-lg hover:bg-primary-pale text-gray-400 hover:text-primary inline-flex items-center justify-center transition-colors relative"
                                            title="View Order Details"
                                        >
                                            {!isFinance && !order.isViewed && (
                                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse border border-white"></span>
                                            )}
                                            <Eye
                                                size={18}
                                            />
                                        </Link>
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <TableEmptyState filtered={Boolean(status)} columns={isFinance ? 6 : 9} />
                        )}
                    </tbody>
                </table>
            </div>}
            <Pagination compact currentPage={data?.pagination?.page} totalPages={data?.pagination?.totalPages} onPageChange={setPage} />
        </div>
    );
};

const TableLoadingState = () => (
    <tr>
        <td colSpan="9" className="px-8 py-16 text-center">
            <div className="flex flex-col items-center gap-3">
                <Loader2 className="animate-spin text-primary" size={32} />
                <span className="text-sm font-medium text-gray-500">
                    Loading orders...
                </span>
            </div>
        </td>
    </tr>
);

const TableEmptyState = ({ filtered, columns }) => (
    <tr>
        <td colSpan={columns} className="px-8 py-20 text-center">
            <div className="flex flex-col items-center gap-3">
                <Package size={40} className="text-gray-300" />
                <div>
                    <p className="text-sm font-semibold text-gray-900">
                        No orders found
                    </p>
                    <p className="text-sm text-gray-500 mt-1">
                        {filtered ? "Choose a different status to see more orders." : "Orders will appear here once customers place them."}
                    </p>
                </div>
        </div>
        </td>
    </tr>
);

export default OrdersList;
