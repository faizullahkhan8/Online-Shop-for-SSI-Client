import { useState } from "react";
import { Link } from "react-router-dom";
import { useEmailTemplatePreview } from "../api/hooks/settings.api";

const field = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-primary-dark";
const button = "inline-flex min-h-11 items-center rounded-lg border border-gray-300 px-4 text-sm font-semibold text-primary-dark hover:bg-gray-50 disabled:opacity-50";
const primary = "min-h-11 rounded-lg bg-primary-dark px-4 text-sm font-semibold text-white disabled:opacity-50";

export default function EmailTemplatesPanel({ event, active, data, save, test, reload }) {
    const definition = data.events[event];
    const rule = data.rules[event] ?? data.defaults?.[event];
    const index = rule?.steps.findIndex(step => step.channel === "email") ?? -1;
    const step = rule?.steps[index];
    const sender = data.senders.find(entry => entry.id === step?.sender);
    const [draft, setDraft] = useState(null);
    const [recipient, setRecipient] = useState("");
    const [mobile, setMobile] = useState(false);
    const { saved, draft: preview } = useEmailTemplatePreview(event, data.revision, active);
    const copy = draft?.copy ?? step;
    const busy = save.isPending || test.isPending || preview.isPending;
    const rendered = preview.data ?? saved.data;
    const error = save.error ?? test.error ?? preview.error;
    const configureUrl = `?tab=notifications&event=${encodeURIComponent(event)}`;
    const input = () => ({
        event,
        revision: draft?.revision ?? data.revision,
        rule: draft ? draft.rule : rule,
    });
    const edit = change => {
        const original = draft?.rule ?? rule;
        const nextCopy = { subject: copy.subject, message: copy.message, ...change };
        setDraft({
            revision: draft?.revision ?? data.revision,
            copy: nextCopy,
            rule: { ...original, steps: original.steps.map((item, position) => position === index ? { ...item, ...nextCopy } : item) },
        });
        preview.reset();
        save.reset();
        test.reset();
    };

    return <div className="grid min-w-0 gap-5 2xl:grid-cols-[minmax(18rem,1fr)_minmax(0,1.5fr)]">
        <div className="min-w-0 space-y-4">
            {sender ? <>
                <p className="break-all text-sm text-gray-700">Sender <strong>{sender.from}</strong></p>
                <fieldset disabled={busy} className="min-w-0 space-y-3">
                    <label className="block space-y-1 text-sm font-semibold">Subject
                        <input className={field} value={copy.subject} placeholder={definition.subject} maxLength={150}
                            onChange={event => edit({ subject: event.target.value })} />
                    </label>
                    <label className="block space-y-1 text-sm font-semibold">Message
                        <textarea className={field} value={copy.message} placeholder={definition.message} maxLength={4000} rows={5}
                            onChange={event => edit({ message: event.target.value })} />
                    </label>
                    <p className="text-sm text-gray-600">Available placeholders {definition.variables.map(name => `{{${name}}}`).join(", ")}. Leave a field blank to use its default.</p>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className={button} disabled={!draft} onClick={() => {
                            const { event: selected, ...values } = input();
                            preview.mutate(values);
                        }}>Preview draft</button>
                        <button type="button" className={primary} disabled={!draft} onClick={() => {
                            save.mutate(input(), { onSuccess: () => { setDraft(null); preview.reset(); } });
                        }}>{save.isPending ? "Saving…" : "Save template"}</button>
                        {draft && <button type="button" className={button} onClick={() => {
                            setDraft(null); preview.reset(); save.reset(); test.reset();
                        }}>Discard draft</button>}
                    </div>
                </fieldset>
                <form className="space-y-2 rounded-xl border border-gray-200 p-3" onSubmit={event => {
                    event.preventDefault();
                    if (!busy) test.mutate({ ...input(), index, destination: recipient.trim() });
                }}>
                    <label className="block space-y-1 text-sm font-semibold">Test inbox
                        <input type="email" required maxLength={254} className={field} value={recipient} disabled={busy}
                            onChange={event => { setRecipient(event.target.value); test.reset(); }} />
                    </label>
                    <button type="submit" className={button} disabled={busy || !recipient.trim()}>{test.isPending ? "Sending…" : "Send test email"}</button>
                    <p className="text-sm text-gray-600">Uses sample data and your current draft.</p>
                </form>
                {save.isSuccess && <p role="status" className="text-sm text-green-800">Template saved.</p>}
                {test.data && <p role="status" className="text-sm text-gray-700">{test.data.result.status === "accepted"
                    ? "The provider accepted the test email. Check your inbox."
                    : `Test email status: ${test.data.result.status}.`}</p>}
            </> : <>
                <p className="text-sm text-gray-700">Connect an email sender for this event to edit the template or send a test.</p>
                <Link className={button} to={configureUrl}>Configure delivery</Link>
            </>}
            {error && <div role="alert" className="space-y-2 text-sm text-red-800">
                <p>{error.response?.data?.message || "Could not complete the request."}</p>
                {error.response?.status === 409 && <button type="button" className={button}
                    onClick={() => { setDraft(null); preview.reset(); save.reset(); test.reset(); reload(); }}>Discard draft and reload</button>}
            </div>}
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white p-3">
                <div className="min-w-0">
                    <h3 className="text-sm font-bold">{preview.data ? "Draft preview" : sender ? "Saved preview" : "Default preview"}</h3>
                    {rendered && <p className="break-words text-sm text-gray-700">{rendered.subject}</p>}
                </div>
                <button className={button} type="button" aria-pressed={mobile} onClick={() => setMobile(!mobile)}>Mobile width</button>
            </div>
            {rendered ? <iframe title={`Sample email for ${definition.label}`} sandbox="" srcDoc={rendered.html}
                className={`mx-auto block h-[36rem] w-full border-0 ${mobile ? "max-w-[360px]" : ""}`} />
                : saved.isError ? <p role="alert" className="p-4 text-sm text-red-800">Preview unavailable. <button type="button" className="underline" onClick={() => saved.refetch()}>Try again</button></p>
                    : <p role="status" className="p-4 text-sm text-gray-600">Loading sample email…</p>}
        </div>
    </div>;
}
