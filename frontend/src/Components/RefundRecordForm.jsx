import { useState } from "react";
import Button from "../UI/Button";

const fieldClass = "mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm";

export default function RefundRecordForm({ tracking, currency = "PKR", requests = [], items = [], busy, loading, onRecord }) {
    const [target, setTarget] = useState("");
    const [amount, setAmount] = useState("");
    const [reference, setReference] = useState("");
    const choices = (tracking?.requests ?? []).map(request => {
        const record = requests.find(entry => entry._id === request.id);
        const item = items.find(line => line._id === record?.itemId);
        const label = item?.name ? `${item.name}${item.variantName ? ` · ${item.variantName}` : ""}` : "Return request";
        return { ...request, label: `${label} #${request.id.slice(0, 8).toUpperCase()}` };
    });
    if (tracking?.orderOutstanding > 0) choices.unshift({ id: "order", label: "Order cancellation", outstanding: tracking.orderOutstanding });
    const selected = choices.find(choice => choice.id === target);
    const limit = Math.min(tracking?.totalOutstanding ?? 0, selected?.outstanding ?? 0);

    return <>
        {tracking?.reviewRequired && <p className="text-sm font-medium text-amber-900">A previous refund needs review before its return can be marked paid.</p>}
        {!tracking?.reviewRequired && tracking?.totalOutstanding > 0 && choices.length > 0 && <form className="space-y-3" onSubmit={async event => {
            event.preventDefault();
            if (busy || !selected || !(Number(amount) > 0) || Number(amount) > limit) return;
            if (await onRecord({ amount: Number(amount), reference, returnRequestId: target === "order" ? undefined : target })) {
                setAmount("");
                setReference("");
                setTarget("");
            }
        }}>
            <p className="text-sm text-gray-600">Record the refund after you have returned the payment.</p>
            <label className="block text-sm font-medium">Refund for
                <select required className={fieldClass} value={selected ? target : ""} disabled={busy}
                    onChange={event => { setTarget(event.target.value); setAmount(""); }}>
                    <option value="">Choose a refund</option>
                    {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label} · {currency} {choice.outstanding.toFixed(2)} due</option>)}
                </select>
            </label>
            <label className="block text-sm font-medium">Refund amount ({currency})
                <input className={fieldClass} required type="number" min="0.01" max={limit || undefined} step="0.01" value={amount} disabled={busy || !selected} onChange={event => setAmount(event.target.value)} />
            </label>
            <label className="block text-sm font-medium">Transaction reference
                <input className={fieldClass} required maxLength={200} value={reference} disabled={busy || !selected} onChange={event => setReference(event.target.value)} />
            </label>
            <Button type="submit" loading={loading} disabled={busy || !selected}>{loading ? "Recording refund…" : "Record completed refund"}</Button>
        </form>}
    </>;
}
