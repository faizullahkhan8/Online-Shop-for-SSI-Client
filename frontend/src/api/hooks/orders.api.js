import { useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ORDER_ROUTES } from "../routes";
import apiClient from "../apiClient.js";
import { toast } from "react-toastify";
import { useSelector } from "react-redux";
import { refreshReturnQueries } from "../../hooks/useReturnUpdates";

export const useGetUnreadOrdersCount = (enabled = true) => {
    const queryClient = useQueryClient();

    const { data, isLoading: loading, error } = useQuery({
        queryKey: ["unread-orders-count"],
        enabled,
        queryFn: async () => {
            const res = await apiClient.get("/orders/unread-count");
            return res.data;
        }
    });

    const getUnreadCount = async () => {
        try {
            return await queryClient.fetchQuery({
                queryKey: ["unread-orders-count"],
                queryFn: async () => {
                    const res = await apiClient.get("/orders/unread-count");
                    return res.data;
                }
            });
        } catch (error) {
            console.error("Error fetching unread orders count:", error);
        }
    };

    return { getUnreadCount, count: data?.count || 0, loading, error };
};

export const useMarkOrderViewed = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.patch(`/orders/${id}/mark-viewed`);
            return res.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["unread-orders-count"] });
            queryClient.invalidateQueries({ queryKey: ["orders"] });
        },
        onError: (error) => {
            console.error("Error marking order viewed:", error);
        }
    });

    const markOrderViewed = async (id) => {
        try {
            return await mutation.mutateAsync(id);
        } catch {
            return null;
        }
    };

    return { markOrderViewed, loading: mutation.isPending };
};

export const usePlaceOrder = () => {
    const queryClient = useQueryClient();
    const inFlight = useRef(false);
    const pending = useRef(null);

    const mutation = useMutation({
        mutationFn: async (orderData) => {
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(orderData)));
            const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
            const storageKey = `checkout:${fingerprint}`;
            if (pending.current?.fingerprint !== fingerprint) {
                let key;
                try { key = sessionStorage.getItem(storageKey); } catch { /* Memory fallback. */ }
                pending.current = { fingerprint, key: key || crypto.randomUUID() };
            }
            try { sessionStorage.setItem(storageKey, pending.current.key); } catch { /* Memory fallback. */ }
            const response = await apiClient.post(ORDER_ROUTES.PLACE, orderData, { headers: { "Idempotency-Key": pending.current.key } });
            try { sessionStorage.removeItem(storageKey); } catch { /* Memory fallback. */ }
            pending.current = null;
            return response.data;
        },
        onSuccess: (data) => {
            if (data) {
                toast.success("Order placed successfully.");
                queryClient.invalidateQueries({ queryKey: ["orders"] });
                queryClient.invalidateQueries({ queryKey: ["my-orders"] });
                queryClient.invalidateQueries({ queryKey: ["unread-orders-count"] });
            }
        },
        onError: (error) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. try again!";
            toast.error(errorMessage);
            console.log("Error in place order: ", error.message);
        }
    });

    const placeOrder = async (orderData, options) => {
        if (inFlight.current) return undefined;
        inFlight.current = true;
        try {
            return await mutation.mutateAsync(orderData, options);
        } catch {
            return undefined;
        } finally {
            inFlight.current = false;
        }
    };

    return { placeOrder, loading: mutation.isPending };
};

const mapOrderPage = data => ({
    ...data,
    orders: (data.orders || []).map(order => ({
        ...order, id: order._id, date: order.createdAt, totalAmount: order.grandTotal ?? order.totalAmount,
    })),
});

export const useGetAllOrder = ({ page = 1, status } = {}) => {
    const user = useSelector(state => state.auth.user);
    const { data, isLoading: loading, error, refetch } = useQuery({
        queryKey: ["orders", "list", user?._id, user?.role, page, status],
        queryFn: async ({ signal }) => (await apiClient.get(ORDER_ROUTES.GET_ALL, {
            params: { page, status, view: "summary" }, signal,
        })).data,
        select: mapOrderPage,
    });
    return { data, loading, error, refetch };
};

export const useGetUserOrders = ({ page = 1, limit = 20, enabled = true } = {}) => {
    const userId = useSelector(state => state.auth.user?._id);
    const { data, isLoading: loading, error, refetch } = useQuery({
        queryKey: ["my-orders", userId, page, limit],
        enabled: enabled && Boolean(userId),
        queryFn: async ({ signal }) => (await apiClient.get(ORDER_ROUTES.MY_ORDERS, {
            params: { page, limit, view: "summary" }, signal,
        })).data,
        select: mapOrderPage,
    });
    return { data, loading, error, refetch };
};

export const useGetOrderById = (defaultId = null) => {
    const queryClient = useQueryClient();

    const { data, isLoading: loading, error } = useQuery({
        queryKey: ["orders", defaultId],
        queryFn: async () => {
            const response = await apiClient.get(`${ORDER_ROUTES.GET_BY_ID}/${defaultId}`, { params: { view: "detail" } });
            if (response.data?.order) {
                const o = response.data.order;
                response.data.order = {
                    ...o,
                    id: o._id,
                    date: o.createdAt,
                    totalAmount: o.grandTotal ?? o.totalAmount,
                };
            }
            return response.data;
        },
        enabled: defaultId !== null
    });

    const getOrderById = async (orderId) => {
        try {
            return await queryClient.fetchQuery({
                queryKey: ["orders", orderId],
                queryFn: async () => {
                    const response = await apiClient.get(`${ORDER_ROUTES.GET_BY_ID}/${orderId}`, { params: { view: "detail" } });
                    if (response.data?.order) {
                        const o = response.data.order;
                        response.data.order = {
                            ...o,
                            id: o._id,
                            date: o.createdAt,
                            totalAmount: o.grandTotal ?? o.totalAmount,
                        };
                    }
                    return response.data;
                }
            });
        } catch (error) {
            const errorMessage = error.response?.data?.message || "Something went wrong. try again!";
            toast.error(errorMessage);
            console.log("Error in get order by id: ", error.message);
            return undefined;
        }
    };

    return { getOrderById, loading, data, error };
};

async function syncUpdatedOrder(client, orderId, data) {
    if (!data?.order) return;
    const key = ["orders", orderId];
    await client.cancelQueries({ queryKey: key, exact: true });
    const order = data.order;
    client.setQueryData(key, { ...data, order: {
        ...order, id: order._id, date: order.createdAt,
        totalAmount: order.grandTotal ?? order.totalAmount,
    } });
    client.invalidateQueries({ queryKey: ["orders"] });
    client.invalidateQueries({ queryKey: ["my-orders"] });
}

async function refreshUnconfirmedOrder(client, orderId, error) {
    if (error.response && error.response.status !== 409 && error.response.status < 500) return;
    await Promise.all([
        client.invalidateQueries({ queryKey: ["orders", orderId], exact: true }),
        client.invalidateQueries({ queryKey: ["my-orders"] }),
    ]);
}

export const useUpdateOrderStatus = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ orderId, status }) => {
            const response = await apiClient.patch(`${ORDER_ROUTES.UPDATE}/${orderId}`, { status });
            return response.data;
        },
        onSuccess: (data, { orderId }) => syncUpdatedOrder(queryClient, orderId, data),
        onError: async (error, { orderId }) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. try again!";
            toast.error(errorMessage);
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        }
    });

    const updateOrderStatus = async (variables) => {
        try {
            return await mutation.mutateAsync(variables);
        } catch {
            return undefined;
        }
    };

    return { updateOrderStatus, loading: mutation.isPending };
};

export const useUpdatePaymentStatus = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ orderId, ispaid, reference }) => {
            const response = await apiClient.patch(`${ORDER_ROUTES.UPDATE_PAYMENT || "/orders/payment"}/${orderId}`, { ispaid, reference });
            return response.data;
        },
        onSuccess: (data, { orderId }) => syncUpdatedOrder(queryClient, orderId, data),
        onError: async (error, { orderId }) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. try again!";
            toast.error(errorMessage);
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        }
    });

    const updatePaymentStatus = async (variables) => {
        try {
            return await mutation.mutateAsync(variables);
        } catch {
            return undefined;
        }
    };

    return { updatePaymentStatus, loading: mutation.isPending };
};

export const useDeleteOrder = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (orderId) => {
            const response = await apiClient.delete(`${ORDER_ROUTES.DELETE}/${orderId}`);
            return response.data;
        },
        onSuccess: (data) => {
            if (data) {
                queryClient.invalidateQueries({ queryKey: ["orders"] });
                queryClient.invalidateQueries({ queryKey: ["my-orders"] });
            }
        },
        onError: async (error, orderId) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. try again!";
            toast.error(errorMessage);
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        }
    });

    const deleteOrder = async (orderId) => {
        try {
            return await mutation.mutateAsync(orderId);
        } catch {
            return undefined;
        }
    };

    return { deleteOrder, loading: mutation.isPending };
};

export const useCancelOrderItem = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ orderId, itemId, reason }) => {
            const response = await apiClient.put(`${ORDER_ROUTES.CANCEL_ITEM || "/orders"}/${orderId}/items/${itemId}/cancel`, { reason });
            if (response.data?.order) {
                const o = response.data.order;
                response.data.order = {
                    ...o,
                    id: o._id,
                    date: o.createdAt,
                    totalAmount: o.grandTotal ?? o.totalAmount,
                };
            }
            return response.data;
        },
        onSuccess: (data, { orderId }) => {
            if (data?.success) toast.success("Order item cancelled successfully.");
            return syncUpdatedOrder(queryClient, orderId, data);
        },
        onError: async (error, { orderId }) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. Try again!";
            toast.error(errorMessage);
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        }
    });

    const cancelOrderItem = async (variables) => {
        try {
            return await mutation.mutateAsync(variables);
        } catch {
            return undefined;
        }
    };

    return { cancelOrderItem, loading: mutation.isPending };
};

export const useCancelOrder = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ orderId, reason }) => {
            const response = await apiClient.put(`${ORDER_ROUTES.CANCEL || "/orders"}/${orderId}/cancel`, { reason });
            if (response.data?.order) {
                const o = response.data.order;
                response.data.order = {
                    ...o,
                    id: o._id,
                    date: o.createdAt,
                    totalAmount: o.grandTotal ?? o.totalAmount,
                };
            }
            return response.data;
        },
        onSuccess: (data, { orderId }) => {
            if (data?.success) toast.success("Order cancelled successfully.");
            return syncUpdatedOrder(queryClient, orderId, data);
        },
        onError: async (error, { orderId }) => {
            const errorMessage = error.response?.data?.message || "Something went wrong. Try again!";
            toast.error(errorMessage);
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        }
    });

    const cancelOrder = async (variables) => {
        try {
            return await mutation.mutateAsync(variables);
        } catch {
            return undefined;
        }
    };

    return { cancelOrder, loading: mutation.isPending };
};

export const useRecordRefund = () => {
    const queryClient = useQueryClient();
    const mutation = useMutation({
        mutationFn: async ({ orderId, amount, reference, returnRequestId }) => (await apiClient.post(`/orders/${orderId}/refunds`, { amount, reference, returnRequestId })).data,
        onSuccess: async (data, { orderId }) => {
            toast.success("Refund recorded.");
            await syncUpdatedOrder(queryClient, orderId, data);
            await refreshReturnQueries(queryClient, orderId);
        },
        onError: async (error, { orderId }) => {
            toast.error(error.response?.data?.message || "Unable to record refund.");
            await refreshUnconfirmedOrder(queryClient, orderId, error);
        },
    });
    return { recordRefund: async values => { try { return await mutation.mutateAsync(values); } catch { return undefined; } }, loading: mutation.isPending };
};
