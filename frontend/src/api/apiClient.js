import axios from "axios";

let onAuthFailure = () => {};
export const setAuthFailureHandler = handler => { onAuthFailure = handler; };

const apiClient = axios.create({
    baseURL: import.meta.env?.VITE_BACKEND_URL,
    headers: { "Content-Type": "application/json" },
    timeout: 60000,
    withCredentials: true,
});

const sessionRoute = url => /(?:^|\/)users\/(login|verify-phone|logout|getAccessToken)\/?(?:[?#]|$)/.exec(url || "")?.[1];
let sessionGeneration = 0;
let refreshTask;

function expireSession(generation) {
    if (generation === sessionGeneration) {
        sessionGeneration++;
        onAuthFailure();
    }
}

function refreshAccess(generation) {
    if (refreshTask?.generation === generation) return refreshTask.promise;

    const task = { generation };
    task.promise = apiClient.get("/users/getAccessToken").finally(() => {
        if (refreshTask === task) refreshTask = undefined;
    });
    refreshTask = task;
    return task.promise;
}

apiClient.interceptors.request.use(config => {
    config.sessionGeneration = sessionGeneration;
    return config;
});

apiClient.interceptors.response.use(response => {
    const route = sessionRoute(response.config?.url);
    if (response.data?.success && ["login", "verify-phone", "logout"].includes(route)) {
        sessionGeneration++;
    }
    return response;
}, async error => {
    const original = error.config;
    if (!original || error.response?.status !== 401 || original.sessionGeneration !== sessionGeneration) throw error;

    const route = sessionRoute(original.url);
    const { code, message } = error.response.data || {};
    if (code === "SESSION_EXPIRED" || route === "getAccessToken") {
        expireSession(original.sessionGeneration);
        throw error;
    }

    // Only retry a request the server rejected at its authentication boundary.
    if (!route && message === "Access token expired" && !original._retry) {
        original._retry = true;
        await refreshAccess(original.sessionGeneration);
        if (original.sessionGeneration === sessionGeneration) return apiClient(original);
    }

    throw error;
});

export default apiClient;
