import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "../api/apiClient";

const input = "min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base";
const button = "min-h-11 rounded-xl border border-gray-300 bg-white px-4 font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50";
const label = "block space-y-1 text-sm font-semibold text-gray-800";
const errorText = error => error?.response?.data?.message || "Could not complete the request.";

export function SupportReply({ revision }) {
    const [email, setEmail] = useState("");
    const [reply, setReply] = useState("");
    const [requestId, setRequestId] = useState("");
    const mutation = useMutation({
        mutationFn: async body => (await apiClient.post("/settings/notifications/support/reply", body)).data,
        onSuccess: () => { setEmail(""); setReply(""); setRequestId(""); },
    });
    return <form className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4" onSubmit={event => {
        event.preventDefault();
        const id = requestId || crypto.randomUUID();
        setRequestId(id);
        mutation.mutate({ email, reply, requestId: id, revision });
    }}>
        <h3 className="font-semibold text-gray-900">Reply to a customer</h3>
        <p className="text-sm text-gray-600">Uses the saved support rule and the customer’s verified account email.</p>
        <label className={label}><span>Customer email</span><input className={input} type="email" required maxLength={254}
            value={email} disabled={mutation.isPending} onChange={e => { setEmail(e.target.value); setRequestId(""); mutation.reset(); }} /></label>
        <label className={label}><span>Reply</span><textarea className={input} required rows={4} maxLength={2000}
            value={reply} disabled={mutation.isPending} onChange={e => { setReply(e.target.value); setRequestId(""); mutation.reset(); }} /></label>
        <button className={button} disabled={mutation.isPending || !reply.trim()}>{mutation.isPending ? "Queueing…" : "Queue support reply"}</button>
        {mutation.data && <p role="status" className="text-sm text-green-800">{mutation.data.message}</p>}
        {mutation.error && <p role="alert" className="text-sm text-red-700">{errorText(mutation.error)}</p>}
    </form>;
}

export function PromotionQueue({ settingsRevision }) {
    const [id, setId] = useState("");
    const client = useQueryClient();
    const promotions = useQuery({ queryKey: ["notification-active-promotions"], queryFn: async () => (await apiClient.get("/promotions/active")).data.data });
    const key = ["promotion-notification-status", id];
    const endpoint = `/promotions/${id}/notifications`;
    const status = useQuery({ queryKey: key, enabled: Boolean(id), queryFn: async () => (await apiClient.get(endpoint)).data });
    const queue = useMutation({
        mutationFn: async () => (await apiClient.post(endpoint, { revision: status.data.revision, settingsRevision })).data,
        onSuccess: result => client.setQueryData(key, result),
    });
    return <section className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
        <h3 className="font-semibold text-gray-900">Announce a promotion</h3>
        <p className="text-sm text-gray-600">Queue up to 50 opted-in customers at a time. Preferences are checked again before delivery.</p>
        <label className={label}><span>Active promotion</span><select className={input} value={id} disabled={queue.isPending} onChange={event => { setId(event.target.value); queue.reset(); }}>
            <option value="">Choose a promotion</option>
            {promotions.data?.map(promo => <option key={promo._id} value={promo._id}>{promo.title}</option>)}
        </select></label>
        <button type="button" className={button} disabled={!status.data || status.data.complete || queue.isPending}
            onClick={() => queue.mutate()}>{queue.isPending ? "Queueing…" : "Queue next batch"}</button>
        {queue.data && <p role="status" className="text-sm text-green-800">{queue.data.queued} customer records queued in this batch.</p>}
        {status.data?.complete && <p role="status" className="text-sm text-gray-700">Audience queueing is complete. Check delivery history for outcomes.</p>}
        {(promotions.error || status.error || queue.error) && <p role="alert" className="text-sm text-red-700">{errorText(queue.error ?? status.error ?? promotions.error)}</p>}
        {queue.error?.response?.status === 409 && <button type="button" className={button} onClick={() => { queue.reset(); status.refetch(); }}>Refresh campaign status</button>}
    </section>;
}
