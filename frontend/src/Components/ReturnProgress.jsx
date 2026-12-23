import { Link } from "react-router-dom";
import { RotateCcw } from "lucide-react";

const labels = {
    requested: "Requested", approved: "Approved", received: "Item received", refund_pending: "Refund pending",
    partially_refunded: "Partially refunded", payment_returned: "Payment returned",
    replacement_dispatched: "Replacement dispatched", no_refund_due: "Closed · no refund due", rejected: "Rejected",
};

export function ReturnBadge({ summary, to }) {
    if (!summary) return null;
    const { openCount, stage, kind } = summary;
    const label = openCount > 1 ? `${openCount} open requests` : stage === "requested"
        ? `${kind === "exchange" ? "Exchange" : "Return"} requested` : labels[stage];
    if (!label) return null;
    const tone = openCount ? "border-amber-200 bg-amber-50 text-amber-900" : stage === "rejected"
        ? "border-gray-200 bg-gray-50 text-gray-700" : "border-primary-light bg-primary-pale text-primary-dark";
    return <Link to={to} className="inline-flex min-h-11 max-w-full items-center rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-primary-dark">
        <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-xs font-semibold ${tone}`}>
            <RotateCcw size={13} className="shrink-0" aria-hidden="true" />{label}
        </span>
    </Link>;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ReturnTimeline({ progress }) {
    if (!progress?.steps?.length) return null;
    return <ol aria-label="Request progress" className="space-y-2 border-l border-primary-light pl-4 text-sm">
        {progress.steps.map(({ stage, at }, index) => {
            const current = index === progress.steps.length - 1;
            return <li key={stage} aria-current={current ? "step" : undefined} className="relative flex flex-wrap items-baseline gap-x-2">
                <span aria-hidden="true" className={`absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-white ${current ? "bg-primary-dark" : "bg-primary-light"}`} />
                <span className={current ? "font-semibold text-primary-dark" : "text-gray-700"}>{labels[stage]}</span>
                {at && <time dateTime={at} className="text-xs text-gray-600">{dateFormat.format(new Date(at))}</time>}
            </li>;
        })}
    </ol>;
}
