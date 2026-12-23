import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { SOCKET_EVENTS } from "../context/SocketContext";

export function refreshReturnQueries(client, orderId) {
    const queries = [["orders", "list"], ["my-orders"], ["return-queue"]];
    if (orderId) queries.push(["orders", orderId], ["order-returns", orderId]);
    else queries.push(["order-returns"]);
    return Promise.all([
        ...queries.map(queryKey => client.invalidateQueries({ queryKey })),
        client.invalidateQueries({ queryKey: ["finance-order"], predicate: query => !orderId || query.queryKey[2] === orderId }),
    ]);
}

export function useReturnUpdates(socket, isConnected) {
    const client = useQueryClient();
    const { pathname } = useLocation();
    useEffect(() => {
        if (!socket) return;
        const refresh = ({ orderId } = {}) => { void refreshReturnQueries(client, orderId); };
        const reconnect = () => {
            void client.invalidateQueries({ queryKey: ["orders"] });
            refresh();
        };
        socket.on(SOCKET_EVENTS.ORDER_RETURN_UPDATED, refresh);
        socket.on("connect", reconnect);
        if (socket.connected) reconnect();
        return () => {
            socket.off(SOCKET_EVENTS.ORDER_RETURN_UPDATED, refresh);
            socket.off("connect", reconnect);
        };
    }, [client, socket]);

    useEffect(() => {
        const ordersPage = /^\/(?:admin-dashboard\/orders(?:\/[^/]+)?|orders|order-details\/[^/]+)\/?$/.test(pathname);
        if (isConnected || !ordersPage) return;
        const orderId = pathname.match(/\/(?:order-details|admin-dashboard\/orders)\/([a-f\d]{24})\/?$/i)?.[1];
        const refresh = () => {
            if (document.visibilityState === "visible") void refreshReturnQueries(client, orderId);
        };
        const timer = window.setInterval(refresh, 30_000);
        window.addEventListener("focus", refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
        };
    }, [client, isConnected, pathname]);
}
