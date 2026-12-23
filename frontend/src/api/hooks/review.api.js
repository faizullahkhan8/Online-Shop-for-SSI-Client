import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "../apiClient";
import { REVIEW_ROUTES } from "../routes";
import { toast } from "react-toastify";

export const useAddReview = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (reviewData) => {
            const response = await apiClient.post(REVIEW_ROUTES.ADD, reviewData);
            return response.data;
        },
        onSuccess: (data, variables) => {
            toast.success("Review submitted successfully");
            queryClient.invalidateQueries({ queryKey: ["products"] });
            if (variables?.productId) {
                queryClient.invalidateQueries({ queryKey: ["reviews", variables.productId] });
                queryClient.invalidateQueries({ queryKey: ["review-eligibility", variables.productId] });
            }
        },
        onError: (error) => {
            const errorMessage = error.response?.data?.message || "Something went wrong";
            toast.error(errorMessage);
            console.log("Error in Add Review", error);
        }
    });

    const addReview = async (reviewData) => {
        try {
            return await mutation.mutateAsync(reviewData);
        } catch {
            return { success: false };
        }
    };

    return { addReview, loading: mutation.isPending };
};

export const useReviewEligibility = (productId, userId, open) => useQuery({
    queryKey: ["review-eligibility", productId, userId],
    enabled: Boolean(productId && userId && open),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
        const { data } = await apiClient.get(`${REVIEW_ROUTES.GET_BY_PRODUCT}/${productId}/eligibility`, { signal });
        return data.status;
    },
});

export const useGetProductReviews = (productId, { page = 1, rating } = {}) => {
    const { data, isLoading, isPlaceholderData, isError, isFetching, refetch } = useQuery({
        queryKey: ["reviews", productId, page, rating],
        queryFn: async ({ signal }) => {
            const response = await apiClient.get(`${REVIEW_ROUTES.GET_BY_PRODUCT}/${productId}`, { params: { page, rating }, signal });
            if (response.data?.success && Array.isArray(response.data.reviews)) return response.data;
            throw new Error("Could not load reviews");
        },
        enabled: Boolean(productId),
        placeholderData: (previous, query) => query?.queryKey[1] === productId ? previous : undefined,
    });
    return { reviews: data?.reviews || [], pagination: data?.pagination, summary: data?.summary,
        loading: isLoading || isPlaceholderData, isError, isFetching, refetch };
};
