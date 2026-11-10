import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Inbox, Mail, RefreshCw } from "lucide-react";
import apiClient from "../../api/apiClient";
import { usePendingActions } from "../../hooks/usePendingActions";
import Button from "../../UI/Button";
import { QueryError, QueryLoading } from "../../UI/QueryState";

const statuses = {
    new: { label: "New", style: "bg-primary-pale text-primary-dark" },
    "in-progress": { label: "In progress", style: "bg-amber-50 text-amber-900" },
    resolved: { label: "Resolved", style: "bg-slate-100 text-slate-700" },
};
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const selectClass = "min-h-11 rounded-xl border border-gray-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-primary-dark";

function EnquiryRow({ entry, onSaved }) {
    const statusId = useId();
    const [draftStatus, setDraftStatus] = useState(null);
    const status = draftStatus ?? entry.status;
    const [error, setError] = useState("");
    const { pending, run } = usePendingActions();
    const busy = Boolean(pending.status);
    const current = statuses[entry.status];

    const save = event => {
        event.preventDefault();
        if (status === entry.status) return;
        void run("status", "Saving…", async () => {
            setError("");
            try {
                const { data } = await apiClient.patch(`/contact-enquiries/${entry._id}`, { status, expectedStatus: entry.status });
                setDraftStatus(null);
                await onSaved(data);
            } catch (failure) {
                setError(failure.response?.data?.message || "Could not confirm the status update. Please try again.");
                if (!failure.response || [404, 409].includes(failure.response.status)) await onSaved();
            }
        });
    };

    return (
        <li>
            <details className="group">
                <summary className="flex cursor-pointer list-none items-start gap-3 rounded-lg px-4 py-4 hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-dark sm:items-center sm:gap-5 sm:px-5 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-bold text-slate-900">{entry.subject}</span>
                        <span className="mt-1 block break-words text-xs leading-relaxed text-slate-600">
                            {entry.name} <span aria-hidden="true">·</span> <time dateTime={entry.createdAt}>{dateFormatter.format(new Date(entry.createdAt))}</time>
                        </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${current.style}`}>{current.label}</span>
                    <ChevronDown size={16} aria-hidden="true" className="mt-1 shrink-0 text-slate-600 group-open:rotate-180 sm:mt-0" />
                </summary>

                <div className="border-t border-ui-light px-4 py-5 sm:px-5">
                    <a href={`mailto:${encodeURIComponent(entry.email).replace("%40", "@")}`} className="inline-flex max-w-full items-center gap-2 text-sm font-semibold text-primary-dark underline underline-offset-4">
                        <Mail size={16} aria-hidden="true" className="shrink-0" /><span className="min-w-0 break-all">{entry.email}</span>
                    </a>
                    <p className="mt-4 max-w-3xl whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-slate-800">{entry.message}</p>
                    <form onSubmit={save} className="mt-5 flex flex-wrap items-end gap-2.5 border-t border-ui-light pt-4" aria-busy={busy}>
                        <div className="grid gap-1">
                            <label htmlFor={statusId} className="text-sm font-semibold text-slate-700">Status</label>
                            <select id={statusId} className={selectClass} value={status} disabled={busy} onChange={event => setDraftStatus(event.target.value)}>
                                {Object.entries(statuses).map(([value, option]) => <option value={value} key={value}>{option.label}</option>)}
                            </select>
                        </div>
                        <Button variant="outline" type="submit" loading={busy} disabled={status === entry.status} className="min-w-32">
                            {busy ? pending.status : "Save status"}
                        </Button>
                        <span role="status" className="sr-only">{busy ? "Saving enquiry status" : ""}</span>
                        {error && <p className="basis-full text-sm text-red-800" role="alert">{error}</p>}
                    </form>
                </div>
            </details>
        </li>
    );
}

export default function ContactEnquiriesPage() {
    const filterId = useId();
    const [filter, setFilter] = useState("");
    const [page, setPage] = useState(1);
    const queryClient = useQueryClient();
    const queryKey = ["contact-enquiries", filter, page];
    const { data, isPending, isFetching, isError, refetch } = useQuery({
        queryKey,
        gcTime: 0,
        queryFn: async ({ signal }) => {
            const { data } = await apiClient.get("/contact-enquiries", { signal, params: { page, status: filter || undefined } });
            return data;
        },
    });

    const refresh = async (saved) => {
        if (saved) {
            queryClient.setQueryData(queryKey, cached => cached && ({
                ...cached,
                entries: cached.entries.flatMap(entry => {
                    if (entry._id !== saved._id) return [entry];
                    return !filter || filter === saved.status ? [saved] : [];
                }),
            }));
        }
        await queryClient.invalidateQueries({ queryKey: ["contact-enquiries"] });
    };

    return (
        <section aria-labelledby="enquiries-title" className="mx-auto max-w-5xl space-y-5 py-2 sm:py-4">
            <header>
                <h1 id="enquiries-title" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Contact enquiries</h1>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">Read messages from the storefront and track their follow-up.</p>
            </header>

            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="grid gap-1">
                    <label htmlFor={filterId} className="text-sm font-semibold text-slate-700">Filter by status</label>
                    <select id={filterId} className={selectClass} value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
                        <option value="">All statuses</option>
                        {Object.entries(statuses).map(([value, option]) => <option value={value} key={value}>{option.label}</option>)}
                    </select>
                </div>
                <Button variant="outline" loading={isFetching && !isPending} disabled={isPending} className="min-w-32" onClick={() => void refetch()}>
                    {!isFetching && <RefreshCw size={16} aria-hidden="true" />}
                    {isFetching && !isPending ? "Refreshing…" : "Refresh"}
                </Button>
            </div>

            {isPending && <QueryLoading label="Loading contact enquiries…" variant="table" />}
            {isError && <QueryError message="Could not load contact enquiries." onRetry={() => void refetch()} />}
            {data && <>
                {data.entries.length > 0 ? (
                    <ul className="divide-y divide-ui-light rounded-2xl border border-ui-light bg-white">
                        {data.entries.map(entry => <EnquiryRow key={entry._id} entry={entry} onSaved={refresh} />)}
                    </ul>
                ) : (
                    <div className="rounded-2xl border border-ui-light bg-white px-5 py-10 text-center">
                        <Inbox size={27} className="mx-auto mb-3 text-primary-dark" aria-hidden="true" />
                        <h2 className="font-bold text-slate-900">No enquiries {filter ? "with this status" : "yet"}</h2>
                        <p className="mt-1 text-sm text-slate-600">
                            {filter ? "Choose another status to see more messages." : "Messages submitted on the contact page will appear here."}
                        </p>
                    </div>
                )}
                {(page > 1 || data.totalPages > 1) && <nav aria-label="Enquiry pages" className="flex flex-wrap items-center justify-between gap-2">
                    <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                    <span className="text-sm tabular-nums text-slate-600">Page {page} of {Math.max(page, data.totalPages)}</span>
                    <Button variant="outline" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
                </nav>}
            </>}
        </section>
    );
}
