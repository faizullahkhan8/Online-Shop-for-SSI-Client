import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "../apiClient.js";
import { useSelector } from "react-redux";

export const useGetUnreadPrescriptionsCount = (enabled = true) => {
    const queryClient = useQueryClient();

    const { data, isLoading: loading, error } = useQuery({
        queryKey: ["unread-prescriptions-count"],
        enabled,
        queryFn: async () => {
            const res = await apiClient.get("/prescriptions/unread-count");
            return res.data;
        }
    });

    const getUnreadCount = async () => {
        try {
            return await queryClient.fetchQuery({
                queryKey: ["unread-prescriptions-count"],
                queryFn: async () => {
                    const res = await apiClient.get("/prescriptions/unread-count");
                    return res.data;
                }
            });
        } catch (error) {
            console.error("Error fetching unread prescriptions count:", error);
            return undefined;
        }
    };

    return { getUnreadCount, count: data?.count || 0, loading };
};

export const useMarkPrescriptionViewed = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.put(`/prescriptions/${id}/mark-viewed`);
            return res.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["unread-prescriptions-count"] });
            queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
        },
        onError: (error) => {
            console.error("Error marking prescription viewed:", error);
        }
    });

    const markAsViewed = async (id) => {
        try {
            return await mutation.mutateAsync(id);
        } catch {
            return null;
        }
    };

    return { markAsViewed, loading: mutation.isPending };
};

export const useUploadPrescription = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ formData, onUploadProgress }) => {
            const response = await apiClient.post("/prescriptions", formData, {
                headers: {
                    "Content-Type": "multipart/form-data",
                },
                onUploadProgress,
            });
            return response.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
            queryClient.invalidateQueries({ queryKey: ["unread-prescriptions-count"] });
        },
        onError: (error) => {
            console.error("Error uploading prescription:", error);
        }
    });

    const uploadPrescription = async (formData, onUploadProgress) => {
        try {
            return await mutation.mutateAsync({ formData, onUploadProgress });
        } catch (error) {
            throw error;
        }
    };

    return { uploadPrescription, loading: mutation.isPending };
};

export const useGetAllPrescriptions = ({ page = 1, status } = {}) => {
    const { data, isLoading: loading, error, refetch } = useQuery({
        queryKey: ["prescriptions", "all", page, status],
        queryFn: async ({ signal }) => (await apiClient.get("/prescriptions", { params: { page, status }, signal })).data,
    });
    return { data, loading, error, refetch };
};

export const useGetUserPrescriptions = ({ page = 1 } = {}) => {
    const userId = useSelector(state => state.auth.user?._id);
    const { data, isLoading: loading, error, refetch } = useQuery({
        queryKey: ["prescriptions", "my", userId, page],
        enabled: Boolean(userId),
        queryFn: async ({ signal }) => (await apiClient.get("/prescriptions/my", { params: { page }, signal })).data,
    });
    return { data, loading, error, refetch };
};

export const useUpdatePrescriptionStatus = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async ({ id, status, options }) => {
            const response = await apiClient.put(`/prescriptions/${id}/status`, { status, ...options });
            return response.data;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["prescriptions"] }),
        onError: (error) => {
            console.error("Error updating prescription status:", error);
        }
    });

    const updatePrescriptionStatus = async (id, status, options = {}) => {
        try {
            return await mutation.mutateAsync({ id, status, options });
        } catch (error) {
            throw error;
        }
    };

    return { updatePrescriptionStatus, loading: mutation.isPending };
};

export const useDeletePrescription = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (id) => {
            const response = await apiClient.delete(`/prescriptions/${id}`);
            return response.data;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["prescriptions"] }),
        onError: (error) => {
            console.error("Error deleting prescription:", error);
        }
    });

    const deletePrescription = async (id) => {
        try {
            return await mutation.mutateAsync(id);
        } catch (error) {
            throw error;
        }
    };

    return { deletePrescription, loading: mutation.isPending };
};

export async function fetchPrescriptionDetail(id, signal) {
    const { data } = await apiClient.get("/prescriptions/" + encodeURIComponent(id), { signal });
    return data.prescription;
}

const checkoutPrescriptionKey = (userId, items) => ["prescriptions", "checkout", userId, items];

export function useCheckoutPrescription(items, userId) {
    const client = useQueryClient();
    const status = useQuery({
        queryKey: checkoutPrescriptionKey(userId, items),
        enabled: Boolean(userId && items.length),
        retry: false,
        queryFn: async ({ signal }) => (await apiClient.post("/prescriptions/checkout/status", { items }, {
            signal, timeout: 15000,
        })).data,
    });
    const upload = useMutation({
        mutationFn: async ({ file, items }) => {
            const body = new FormData();
            body.append("image", file);
            body.append("items", JSON.stringify(items));
            return (await apiClient.post("/prescriptions/checkout", body, {
                headers: { "Content-Type": "multipart/form-data" },
            })).data;
        },
        onSuccess: (data, target) => {
            client.setQueryData(checkoutPrescriptionKey(target.userId, target.items), data);
        },
    });
    return { status, upload };
}

export async function fetchCheckoutPrescriptionImage(id, signal) {
    const response = await apiClient.get(`/prescriptions/${id}/checkout-image`, { responseType: "blob", signal });
    return response.data;
}

export const viewPrescriptionDocument = async id =>
    (await apiClient.get(`/prescriptions/${id}/document`, { responseType: "blob" })).data;

export const uploadCheckoutPrescription = async (formData, onUploadProgress) =>
    (await apiClient.post("/prescriptions/checkout", formData, {
        headers: { "Content-Type": "multipart/form-data" }, onUploadProgress,
    })).data;
