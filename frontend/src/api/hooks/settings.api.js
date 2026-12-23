import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { SETTINGS_ROUTES } from "../routes";
import apiClient from "../apiClient.js";
import { toast } from "react-toastify";

export const useGetSettings = ({ admin = false } = {}) => {
    const queryClient = useQueryClient();
    const queryKey = ["settings", admin ? "admin" : "public"];
    const url = admin ? `${SETTINGS_ROUTES.GET}/admin` : SETTINGS_ROUTES.GET;

    const { data, isLoading: loading, isFetching: fetching, error, refetch } = useQuery({
        queryKey,
        queryFn: async () => {
            const response = await apiClient.get(url);
            return response.data;
        }
    });

    const getSettings = async () => {
        try {
            return await queryClient.fetchQuery({
                queryKey,
                queryFn: async () => {
                    const response = await apiClient.get(url);
                    return response.data;
                }
            });
        } catch (error) {
            const errorMessage =
                error.response?.data?.message || "Failed to fetch settings";
            toast.error(errorMessage);
            console.log("Error in get settings: ", error.message);
        }
    };

    return { getSettings, loading, fetching, data, error, refetch };
};

export const useUpdateSettings = () => {
    const queryClient = useQueryClient();

    const mutation = useMutation({
        mutationFn: async (settings) => {
            const response = await apiClient.put(
                SETTINGS_ROUTES.UPDATE,
                settings,
            );
            return response.data;
        },
        onSuccess: () => {
            toast.success("Settings updated.");
            queryClient.invalidateQueries({ queryKey: ["settings"] });
        },
        onError: (error) => {
            const errorMessage =
                error.response?.data?.message || "Failed to update settings";
            toast.error(errorMessage);
            console.log("Error in update settings: ", error.message);
        }
    });

    const updateSettings = async (settings) => {
        try {
            return await mutation.mutateAsync(settings);
        } catch {
            // error is handled by mutation onError
        }
    };

    return { updateSettings, loading: mutation.isPending };
};

export const useSmsTools = () => {
    const queryClient = useQueryClient();
    const attempts = useQuery({ queryKey: ["sms-attempts"],
        queryFn: async () => (await apiClient.get(`${SETTINGS_ROUTES.GET}/sms/attempts`)).data });
    const test = useMutation({
        mutationFn: async (draft) => (await apiClient.post(`${SETTINGS_ROUTES.GET}/sms/test`, draft)).data,
        onSuccess: data => toast.success(data.message),
        onError: error => toast.error(error.response?.data?.message || "Could not send the test SMS."),
        onSettled: () => queryClient.invalidateQueries({ queryKey: ["sms-attempts"] }),
    });
    return { attempts: attempts.data?.attempts || [], attemptsError: attempts.error,
        sendTest: test.mutate, testing: test.isPending };
};

export function useEmailSettings(active) {
    const client = useQueryClient();
    const queryKey = ["email-settings"];
    const url = `${SETTINGS_ROUTES.GET}/email`;
    const query = useQuery({ queryKey, enabled: active, queryFn: async () => (await apiClient.get(url)).data });
    const save = useMutation({
        mutationFn: async (draft) => (await apiClient.put(url, draft)).data,
        onSuccess: (data) => {
            client.setQueryData(queryKey, (previous) => ({ ...data, attempts: previous?.attempts || [] }));
            client.invalidateQueries({ queryKey: ["notification-settings"] });
        },
    });
    const test = useMutation({
        mutationFn: async (input) => (await apiClient.post(`${url}/test`, input)).data,
        onSettled: () => client.invalidateQueries({ queryKey }),
    });
    const mailboxes = useMutation({
        mutationFn: async (id) => (await apiClient.get(`${url}/connections/${encodeURIComponent(id)}/mailboxes`)).data.mailboxes,
    });
    return { query, save, test, mailboxes };
}

export function useNotificationSettings(active) {
    const client = useQueryClient();
    const queryKey = ["notification-settings"];
    const url = `${SETTINGS_ROUTES.GET}/notifications`;
    const query = useQuery({ queryKey, enabled: active, queryFn: async () => (await apiClient.get(url)).data });
    const save = useMutation({
        mutationFn: async ({ event, ...input }) => (await apiClient.put(`${url}/${event}`, input)).data,
        onSuccess: data => {
            client.setQueryData(queryKey, previous => ({ ...previous, ...data }));
            client.invalidateQueries({ queryKey: ["email-settings"] });
            client.invalidateQueries({ queryKey: ["verification-channels"] });
        },
    });
    const test = useMutation({
        mutationFn: async ({ event, ...input }) => (await apiClient.post(`${url}/${event}/test`, input)).data,
    });
    return { query, save, test };
}

export function useVerificationChannels() {
    return useQuery({
        queryKey: ["verification-channels"],
        queryFn: async () => (await apiClient.get(`${SETTINGS_ROUTES.GET}/verification-channels`)).data,
        staleTime: 30_000,
        retry: false,
    });
}

export function useEmailTemplatePreview(event, revision, active) {
    const url = `${SETTINGS_ROUTES.GET}/notifications/${encodeURIComponent(event)}/email-preview`;
    const saved = useQuery({
        queryKey: ["email-template-preview", event, revision],
        enabled: active,
        queryFn: async () => (await apiClient.get(url)).data,
    });
    const draft = useMutation({
        mutationFn: async (input) => (await apiClient.post(url, input)).data,
    });
    return { saved, draft };
}
