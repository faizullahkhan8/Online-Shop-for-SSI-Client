import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useNotificationSettings } from "../api/hooks/settings.api";
import { PromotionQueue, SupportReply } from "./ManualNotificationActions";

const field = "min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-primary-dark";
const button = "min-h-11 rounded-xl border border-gray-300 px-4 font-semibold text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-primary-dark disabled:opacity-50";
const label = "block space-y-1 text-sm font-semibold text-gray-800";
const newStep = channel => ({ channel, sender: "", subject: "", message: "" });
const defaultRule = { mode: "single", steps: [newStep("sms")] };
const sample = { otp: "000000", orderId: "TEST-123", status: "sample", reply: "Thanks for contacting us.", title: "Sample offer" };

function RuleEditor({ event, data, save, test, reload, setEditing }) {
    const definition = data.events[event];
    const [draft, setDraft] = useState(null);
    const [destination, setDestination] = useState("");
    const [testIndex, setTestIndex] = useState(0);
    const [revision, setRevision] = useState(data.revision);
    const errorBox = useRef(null);
    const rule = draft ?? data.rules[event] ?? data.defaults?.[event] ?? defaultRule;
    const busy = save.isPending || test.isPending;
    const change = next => {
        if (!draft) setRevision(data.revision);
        setDraft(next);
        setEditing(true);
        save.reset();
        test.reset();
    };
    const updateStep = (index, values) => change({
        ...rule, steps: rule.steps.map((step, position) => position === index ? { ...step, ...values } : step),
    });
    const changeMode = mode => {
        const first = rule.steps[0] ?? newStep(definition.emailOnly ? "email" : "sms");
        const count = { off: 0, single: 1, both: 2, fallback: 2 }[mode];
        const second = rule.steps[1] ?? newStep(first.channel === "sms" ? "email" : "sms");
        setTestIndex(0);
        change({ mode, steps: [first, second].slice(0, count) });
    };
    const changeChannel = (index, channel) => {
        setTestIndex(0);
        setDestination("");
        change({
            ...rule,
            steps: rule.steps.map((step, position) => position === index ? newStep(channel)
                : step.channel === channel ? newStep(channel === "email" ? "sms" : "email") : step),
        });
    };
    const input = { event, revision: draft ? revision : data.revision, rule };
    const error = save.error ?? test.error;
    const missingSender = rule.steps.some(step => step.channel === "email" && !data.senders.some(sender => sender.id === step.sender));
    const showError = () => requestAnimationFrame(() => errorBox.current?.focus());
    const render = message => message.replace(/\{\{(\w+)\}\}/g, (match, token) => sample[token] ?? match);
    return <fieldset disabled={busy} className="min-w-0 space-y-4">
        <label className={label}>
            <span>Delivery mode</span>
            <select className={field} value={rule.mode} onChange={e => changeMode(e.target.value)}>
                <option value="single">One channel</option>
                {!definition.security && <>
                    {!definition.emailOnly && <><option value="both">Email and SMS</option><option value="fallback">Primary and fallback</option></>}
                    <option value="off">Paused</option>
                </>}
            </select>
        </label>
        {rule.mode === "fallback" && <p className="text-sm text-gray-600">Fallback runs when the first channel confirms it did not accept the message. An uncertain result stays in delivery history for review.</p>}
        {rule.steps.map((step, index) => <section key={index} className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
            <h3 className="font-semibold text-gray-900">{rule.mode === "fallback" ? (index ? "Fallback" : "Primary") : `Channel ${index + 1}`}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}><span>Channel</span><select className={field} value={step.channel} onChange={e => changeChannel(index, e.target.value)}>
                    {!definition.emailOnly && <option value="sms">SMS</option>}<option value="email">Email</option>
                </select></label>
                <label className={label}><span>{step.channel === "email" ? "Email sender" : "SMS provider"}</span>
                    <select className={field} value={step.sender} onChange={e => updateStep(index, { sender: e.target.value })}>
                        <option value="">{step.channel === "email" ? "Choose a connected sender" : "Use active SMS provider"}</option>
                        {(step.channel === "email" ? data.senders : data.smsProviders).map(option =>
                            <option key={option.id} value={option.id}>{option.from ?? option.label}</option>)}
                    </select>
                </label>
            </div>
            {step.channel === "email" && !step.sender && <p className="text-sm text-gray-600">Connect a sender in <Link className="font-semibold text-primary-dark underline" to="?tab=email">Email settings</Link> to use it here.</p>}
            {step.channel === "email" ? <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark underline"
                to={`?tab=templates&channel=email&event=${encodeURIComponent(event)}`}>Edit email template in Templates</Link> : <label className={label}>
                <span>Message template</span>
                <textarea className={field} rows={3} maxLength={step.channel === "email" ? 4000 : 480} value={step.message} onChange={e => updateStep(index, { message: e.target.value })}
                    placeholder={step.channel === "email" ? definition.message : "Leave blank to use the existing SMS template"} />
            </label>}
            <p className="text-sm text-gray-600">Available placeholders: {definition.variables.map(name => `{{${name}}}`).join(", ")}</p>
            <details className="rounded-lg border bg-white p-3 text-sm">
                <summary className="cursor-pointer font-semibold">Preview</summary>
                {step.channel === "email" && <p className="mt-2 font-semibold">{step.subject || definition.subject}</p>}
                <p className="mt-2 whitespace-pre-wrap break-words">{render(step.message || (step.channel === "email" ? definition.message : "Uses the existing SMS template for this event."))}</p>
            </details>
        </section>)}
        {event === "PASSWORD_RESET_OTP" && rule.steps[0]?.channel === "sms" && !data.smsRecoveryEnabled &&
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">SMS password recovery is disabled on this server.</p>}
        {rule.steps.length > 0 && <div className="space-y-2 rounded-xl border border-gray-200 p-4">
            <h3 className="font-semibold text-gray-900">Send a test</h3>
            <p className="text-sm text-gray-600">Uses this draft and sample data. Enter an inbox or phone you control.</p>
            <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
                e.preventDefault();
                save.reset();
                test.mutate({ ...input, index: testIndex, destination: destination.trim() }, { onError: showError });
            }}>
                {rule.steps.length > 1 && <label className={label}><span>Test channel</span><select className={field} value={testIndex} onChange={e => { setTestIndex(Number(e.target.value)); setDestination(""); test.reset(); }}>
                    {rule.steps.map((step, index) => <option key={step.channel} value={index}>{step.channel === "email" ? "Email" : "SMS"}</option>)}
                </select></label>}
                <label className={`${label} min-w-0 grow`}><span>Test recipient</span>
                    <input className={field} type={rule.steps[testIndex]?.channel === "email" ? "email" : "tel"} required maxLength={254} value={destination} onChange={e => setDestination(e.target.value)} />
                </label>
                <button className={button} disabled={missingSender || !destination.trim()}>{test.isPending ? "Sending…" : "Send test"}</button>
            </form>
            {test.data && <p role="status" className="break-words text-sm text-gray-700">Provider result: {test.data.result.status}{test.data.result.errorCode ? ` · ${test.data.result.errorCode.replaceAll("_", " ")}` : ""}</p>}
        </div>}
        {error && <p ref={errorBox} tabIndex={-1} role="alert" className="text-sm text-red-700">{error.response?.data?.message ?? "Could not complete the request."}</p>}
        {error?.response?.status === 409 && <button type="button" className={button} onClick={async () => {
            const result = await reload();
            if (result.isSuccess) { setDraft(null); setEditing(false); save.reset(); test.reset(); }
        }}>Reload saved rules</button>}
        <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={`${button} border-primary-dark bg-primary text-white hover:bg-primary-dark`} disabled={!draft || missingSender}
                onClick={() => { test.reset(); save.mutate(input, { onSuccess: () => { setDraft(null); setEditing(false); }, onError: showError }); }}>
                {save.isPending ? "Saving…" : "Save and apply rule"}
            </button>
            {draft && <button type="button" className={button} onClick={() => { setDraft(null); setEditing(false); setTestIndex(0); save.reset(); test.reset(); }}>Discard edits</button>}
            {save.isSuccess && <p role="status" className="text-sm text-green-800">Rule saved.</p>}
        </div>
    </fieldset>;
}

export default function NotificationSettingsPanel({ active }) {
    const { query, save, test } = useNotificationSettings(active);
    const [params, setParams] = useSearchParams();
    const [editingEvent, setEditingEvent] = useState(null);
    const data = query.data;
    const selected = params.get("event");
    const event = data && Object.hasOwn(data.events, selected) ? selected : "REGISTRATION_OTP";
    const editing = editingEvent === event;
    if (!active && !data) return null;
    return <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
                <h2 className="text-lg font-bold text-gray-900">Notification rules</h2>
                <p className="text-sm text-gray-600">Choose how each event reaches customers using your saved Email and SMS connections.</p>
            </div>
            <Link className={`${button} inline-flex items-center`} to="/admin-dashboard/notifications">Delivery history</Link>
        </header>
        {query.isError ? <p role="alert" className="text-sm text-red-700">Could not load notification settings. <button type="button" className="underline" onClick={() => query.refetch()}>Try again</button></p>
            : !data ? <p role="status" className="text-sm text-gray-600">Loading notification rules…</p>
                : <>
                    {!data.workerEnabled && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The background worker is disabled. Order and prescription messages will wait in the outbox.</p>}
                    <label className={label}><span>Event</span><select className={field} value={event} disabled={editing || save.isPending || test.isPending} onChange={e => {
                        setParams(previous => {
                            const next = new URLSearchParams(previous);
                            next.set("event", e.target.value);
                            return next;
                        });
                        save.reset(); test.reset();
                    }}>
                        {Object.entries(data.events).map(([key, definition]) => <option key={key} value={key}>{definition.label}{data.rules[key] ? " · Custom rule" : ""}</option>)}
                    </select></label>
                    <RuleEditor key={event} event={event} data={data} save={save} test={test} reload={query.refetch}
                        setEditing={value => setEditingEvent(value ? event : null)} />
                    {!editing && data.workerEnabled && data.rules[event]?.mode !== "off" && data.rules[event] && (
                        event === "SUPPORT_REPLY" ? <SupportReply revision={data.revision} />
                            : event === "PROMOTION_ANNOUNCEMENT" ? <PromotionQueue settingsRevision={data.revision} /> : null
                    )}
                </>}
    </section>;
}
