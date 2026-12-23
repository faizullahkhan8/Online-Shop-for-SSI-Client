import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import apiClient from "../../api/apiClient";
import Pagination from "../../Components/Pagination";
import { returnStatusLabels } from "../../Components/OrderReturns";
import { QueryError, QueryLoading } from "../../UI/QueryState";

export default function OrderReturnsPage() {
    const userId = useSelector(state => state.auth.user?._id);
    const [status, setStatus] = useState("requested");
    const [page, setPage] = useState(1);
    const { data, isPending, isError, refetch } = useQuery({
        queryKey: ["return-queue", userId, status, page],
        queryFn: async ({ signal }) => (await apiClient.get("/orders/returns", { params: { status, page }, signal })).data,
    });

    return <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
                <h1 className="text-2xl font-semibold">Returns and exchanges</h1>
                <p className="text-sm text-gray-600">Review requests and open the order to record the next step.</p>
            </div>
            <label className="grid gap-1 text-sm font-medium">Request status
                <select className="min-h-11 rounded-xl border border-gray-300 bg-white px-3" value={status}
                    onChange={event => { setStatus(event.target.value); setPage(1); }}>
                    {Object.entries(returnStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </label>
        </header>
        {isPending && <QueryLoading variant="table" label="Loading return requests…" />}
        {isError && <QueryError message="Could not load return requests." onRetry={refetch} />}
        {data && (data.requests.length ? <ul className="divide-y rounded-2xl border bg-white">
            {data.requests.map(request => <li key={`${request.orderId}:${request._id}`} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                    <p className="font-semibold">{request.itemName} × {request.quantity}</p>
                    <p className="text-sm capitalize text-gray-600">{request.kind} · {returnStatusLabels[request.status]}</p>
                </div>
                <Link className="text-sm font-semibold text-primary-dark underline" to={`/admin-dashboard/orders/${request.orderId}#returns`}>
                    Order #{request.orderId.slice(-8).toUpperCase()}
                </Link>
            </li>)}
        </ul> : <p className="rounded-2xl border bg-white p-5 text-sm text-gray-600">No requests match this status.</p>)}
        <Pagination compact currentPage={data?.pagination.page} totalPages={data?.pagination.totalPages} onPageChange={setPage} />
    </div>;
}
