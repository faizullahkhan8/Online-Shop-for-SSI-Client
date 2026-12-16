import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "../apiClient";

const get = (path, signal, params) => apiClient.get("/collections" + path, { signal, params }).then(response => response.data);
const options = { retry: (attempt, error) => attempt < 1 && (!error.response || error.response.status >= 500) };

export const useCollections = (admin = false, enabled = true) => useQuery({
    enabled,
    ...options,
    queryKey: ["collections", admin ? "admin" : "discoverable"],
    queryFn: ({ signal }) => get(admin ? "/admin" : "", signal),
});

export const useCollectionEditor = id => useQuery({
    ...options,
    queryKey: ["collections", "editor", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => get("/admin/" + id, signal),
});

export const usePublicCollection = (slug, params) => useQuery({
    ...options,
    queryKey: ["collections", "public", slug, params],
    queryFn: ({ signal }) => get("/" + encodeURIComponent(slug), signal, params),
    placeholderData: (previous, lastQuery) => lastQuery?.queryKey[2] === slug ? previous : undefined,
});

export const useCollectionRail = id => useQuery({
    ...options,
    queryKey: ["collections", "rail", id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => get("/rail/" + id, signal),
});

export function useSaveCollection() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async ({ id, values }) => {
            const result = id ? await apiClient.put("/collections/admin/" + id, values)
                : await apiClient.post("/collections/admin", values);
            return result.data.collection;
        },
        onSuccess: collection => {
            client.setQueryData(["collections", "editor", collection._id], { collection });
            client.invalidateQueries({ queryKey: ["collections"] });
            client.invalidateQueries({ queryKey: ["products"] });
            client.invalidateQueries({ queryKey: ["homepage"] });
            client.invalidateQueries({ queryKey: ["menus"] });
        },
    });
}

export function useUploadCollectionCover() {
    return useMutation({
        mutationFn: async file => {
            const data = new FormData();
            data.append("image", file);
            const result = await apiClient.post("/collections/admin/cover", data, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            return result.data.url;
        },
    });
}
