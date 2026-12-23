import { useState } from "react";
import { useEmailSettings } from "../api/hooks/settings.api";

const routes = { security: "OTP and recovery", orders: "Order updates", support: "Support", promotions: "Promotions" };
const providers = { hostinger: "Hostinger Mail API", smtp: "SMTP" };
const input = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm";
const button = "min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50";
const primary = "min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:opacity-50";
const card = "rounded-xl border border-gray-200 bg-white p-4";
const row = "grid gap-3 sm:grid-cols-2";
const errorText = error => error?.response?.data?.message || "Something went wrong. Please try again.";
const deliveryStatus = {
    accepted: "Accepted by provider. Check the recipient inbox.",
    rejected: "Rejected by provider or configuration.",
    unknown: "Provider acceptance could not be confirmed. Check the inbox before trying again.",
};
const errorLabels = {
    mailbox_mismatch: "The API token must grant access to a mailbox with the selected ID and From address.",
    authentication_failed: "Check the connection credential and permissions.",
    provider_rate_limit: "The provider is limiting sends. Wait before trying again.",
    credential_unavailable: "Save a valid connection credential.",
    host_not_approved: "The server does not allow this SMTP host.",
    provider_rejected: "Check sender permissions and provider settings.",
};

function Field({ label, children }) {
    return <label className="grid gap-1.5 text-sm font-medium text-gray-700">{label}{children}</label>;
}

export default function EmailSettingsPanel({ active }) {
    const { query, save, test, mailboxes } = useEmailSettings(active);
    const [draft, setDraft] = useState(null);
    const [senderId, setSenderId] = useState("");
    const [recipient, setRecipient] = useState("");
    const saved = query.data;
    const form = draft ?? saved;

    if (!form) {
        if (query.isError) return <div role="alert" className={card}>Email settings could not load. <button type="button" className={button} onClick={() => query.refetch()}>Retry</button></div>;
        return <p role="status" className={card}>Loading email settings…</p>;
    }

    const change = (updater) => {
        save.reset();
        setDraft(previous => updater(previous ?? saved));
    };
    const patchItem = (collection, id, patch) => change(previous => ({
        ...previous, [collection]: previous[collection].map(entry => entry.id === id ? { ...entry, ...patch } : entry),
    }));
    const addConnection = () => change(previous => ({
        ...previous, connections: [...previous.connections, { id: crypto.randomUUID(), type: "hostinger", name: "", host: "smtp.hostinger.com", port: 587, tls: "starttls", username: "", secret: "" }],
    }));
    const removeConnection = id => change(previous => ({
        ...previous, connections: previous.connections.filter(entry => entry.id !== id),
        senders: previous.senders.map(sender => sender.connectionId === id ? { ...sender, connectionId: "", mailboxId: "" } : sender),
    }));
    const addSender = () => change(previous => ({
        ...previous, senders: [...previous.senders, { id: crypto.randomUUID(), name: "", from: "", replyTo: "", connectionId: "", mailboxId: "" }],
    }));
    const removeSender = id => change(previous => ({
        ...previous, senders: previous.senders.filter(entry => entry.id !== id),
        routes: Object.fromEntries(Object.entries(previous.routes).map(([route, sender]) => [route, sender === id ? "" : sender])),
    }));
    const submit = event => {
        event.preventDefault();
        const { revision, connections, senders, routes: senderRoutes } = form;
        save.mutate({ revision, connections, senders, routes: senderRoutes }, {
            onSuccess: () => { setDraft(null); test.reset(); mailboxes.reset(); },
        });
    };
    const testable = saved?.senders.filter(sender => sender.connectionId) || [];
    const selected = testable.some(sender => sender.id === senderId) ? senderId : testable[0]?.id || "";
    const result = test.data?.result;

    return <section className="space-y-4">
        <form onSubmit={submit} className="space-y-4">
            <fieldset disabled={save.isPending || test.isPending} className="space-y-4">
                <section className={card + " space-y-4"}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div><h3 className="font-bold text-gray-900">Email connections</h3>
                            <p className="text-sm text-gray-600">Save a Hostinger API token or SMTP connection, then assign it to a sender below.</p></div>
                        <button type="button" className={button} disabled={form.connections.length >= 50} onClick={addConnection}>Add connection</button>
                    </div>
                    {form.connections.map(connection => <fieldset key={connection.id} className="space-y-3 rounded-lg border border-gray-200 p-3">
                        <legend className="px-2 text-sm font-semibold">{connection.name || "New connection"}</legend>
                        <div className={row}>
                            <Field label="Connection name"><input className={input} value={connection.name} required maxLength={100} onChange={e => patchItem("connections", connection.id, { name: e.target.value })} /></Field>
                            <Field label="Provider"><select className={input} value={connection.type} onChange={e => {
                                const type = e.target.value;
                                change(previous => ({
                                    ...previous,
                                    connections: previous.connections.map(entry => entry.id === connection.id ? {
                                        host: "smtp.hostinger.com", port: 587, tls: "starttls", username: "",
                                        ...entry, type, secret: "", credentialConfigured: false,
                                    } : entry),
                                    senders: previous.senders.map(sender => sender.connectionId === connection.id
                                        ? { ...sender, replyTo: "", mailboxId: "" } : sender),
                                }));
                            }}>
                                {Object.entries(providers).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select></Field>
                            {connection.type === "smtp" && <>
                                <Field label="SMTP host"><select className={input} value={connection.host} onChange={e => patchItem("connections", connection.id, { host: e.target.value, credentialConfigured: false })}>
                                    {form.smtpHosts.map(host => <option key={host}>{host}</option>)}
                                </select></Field>
                                <Field label="Encryption"><select className={input} value={connection.tls} onChange={e => patchItem("connections", connection.id, { tls: e.target.value, port: e.target.value === "tls" ? 465 : 587 })}>
                                    <option value="tls">TLS</option><option value="starttls">STARTTLS</option>
                                </select></Field>
                                <Field label="Port"><select className={input} value={connection.port} onChange={e => patchItem("connections", connection.id, { port: Number(e.target.value) })}>
                                    {(connection.tls === "tls" ? [465] : [587, 2525]).map(port => <option key={port}>{port}</option>)}
                                </select></Field>
                                <Field label="SMTP username"><input className={input} required value={connection.username} onChange={e => patchItem("connections", connection.id, { username: e.target.value, credentialConfigured: false })} /></Field>
                            </>}
                            <Field label={connection.type === "hostinger" ? "Hostinger API token" : "SMTP password"}>
                                <input className={input} type="password" autoComplete="new-password" maxLength={2048}
                                    required={!connection.credentialConfigured} value={connection.secret || ""}
                                    placeholder={connection.credentialConfigured ? "Configured · leave blank to keep" : undefined}
                                    onChange={e => patchItem("connections", connection.id, { secret: e.target.value })} />
                            </Field>
                        </div>
                        <button type="button" className={button} onClick={() => removeConnection(connection.id)}>Remove connection</button>
                    </fieldset>)}
                </section>

                <section className={card + " space-y-4"}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold text-gray-900">Sender profiles</h3>
                        <button type="button" className={button} disabled={form.senders.length >= 50} onClick={addSender}>Add sender</button>
                    </div>
                    {form.senders.map(sender => {
                        const connection = form.connections.find(entry => entry.id === sender.connectionId);
                        const hostinger = connection?.type === "hostinger";
                        const showMailboxes = mailboxes.variables === sender.connectionId && mailboxes.data;
                        const savedConnection = connection?.credentialConfigured && !connection.secret;
                        return <fieldset key={sender.id} className="space-y-3 rounded-lg border border-gray-200 p-3">
                            <legend className="px-2 text-sm font-semibold">{sender.from || "New sender"}</legend>
                            <div className={row}>
                                <Field label="Display name"><input className={input} required maxLength={100} value={sender.name} onChange={e => patchItem("senders", sender.id, { name: e.target.value })} /></Field>
                                <Field label="From address"><input className={input} type="email" required value={sender.from} onChange={e => patchItem("senders", sender.id, { from: e.target.value })} /></Field>
                                <Field label="Connection"><select className={input} value={sender.connectionId} onChange={e => {
                                    const connectionId = e.target.value;
                                    const usesApi = form.connections.some(connection => connection.id === connectionId && connection.type === "hostinger");
                                    patchItem("senders", sender.id, { connectionId, mailboxId: "", replyTo: usesApi ? "" : sender.replyTo });
                                }}>
                                    <option value="">Unassigned</option>
                                    {form.connections.map(connection => <option key={connection.id} value={connection.id}>{connection.name || "New connection"}</option>)}
                                </select></Field>
                                {hostinger ? <Field label="Hostinger mailbox ID"><input className={input} required value={sender.mailboxId} maxLength={80} onChange={e => patchItem("senders", sender.id, { mailboxId: e.target.value })} /></Field>
                                    : <Field label="Reply-To address"><input className={input} type="email" value={sender.replyTo} onChange={e => patchItem("senders", sender.id, { replyTo: e.target.value })} /></Field>}
                            </div>
                            {hostinger && <p className="text-sm text-gray-600">Replies go to the sender mailbox. Use SMTP to set a separate Reply-To.</p>}
                            {hostinger && savedConnection && (
                                <button type="button" className={button} disabled={mailboxes.isPending}
                                    onClick={() => mailboxes.mutate(sender.connectionId)}>Load saved connection’s mailboxes</button>
                            )}
                            {hostinger && showMailboxes && <Field label="Use an authorized mailbox">
                                <select className={input} value={sender.mailboxId} onChange={e => {
                                    const mailbox = showMailboxes.find(entry => entry.id === e.target.value);
                                    if (mailbox) patchItem("senders", sender.id, { mailboxId: mailbox.id, from: mailbox.address });
                                }}>
                                    <option value="">Select mailbox</option>
                                    {showMailboxes.map(mailbox => <option key={mailbox.id} value={mailbox.id}>{mailbox.address}</option>)}
                                </select>
                            </Field>}
                            {hostinger && mailboxes.variables === sender.connectionId && mailboxes.isError &&
                                <p role="alert" className="text-sm text-red-700">{errorText(mailboxes.error)}</p>}
                            <button type="button" className={button} onClick={() => removeSender(sender.id)}>Remove sender</button>
                        </fieldset>;
                    })}
                </section>

                <section className={card + " space-y-3"}>
                    <h3 className="font-bold text-gray-900">Message routing</h3>
                    <p className="text-sm text-gray-600">These assignments prepare senders for automatic email flows.</p>
                    <div className={row}>{Object.entries(routes).map(([key, label]) => <Field key={key} label={label}>
                        <select className={input} value={form.routes[key]} onChange={e => change(previous => ({ ...previous, routes: { ...previous.routes, [key]: e.target.value } }))}>
                            <option value="">Unassigned</option>
                            {form.senders.map(sender => <option key={sender.id} value={sender.id}>{sender.from || "New sender"}</option>)}
                        </select>
                    </Field>)}</div>
                    {save.isError && <p role="alert" className="text-sm text-red-700">{errorText(save.error)}</p>}
                    {save.error?.response?.status === 409 && <button type="button" className={button} onClick={async () => {
                        const refreshed = await query.refetch();
                        if (refreshed.isSuccess) { setDraft(null); save.reset(); }
                    }}>Discard draft and reload</button>}
                    {save.isSuccess && <p role="status" className="text-sm text-green-800">Email settings saved.</p>}
                    <button type="submit" className={primary} disabled={!draft}>{save.isPending ? "Saving…" : "Save email settings"}</button>
                </section>
            </fieldset>
        </form>

        <form className={card + " space-y-3"} onSubmit={event => {
            event.preventDefault();
            if (!draft && selected) test.mutate({ senderId: selected, to: recipient.trim(), revision: saved.revision });
        }}>
            <h3 className="font-bold text-gray-900">Send test email</h3>
            <p className="text-sm text-gray-600">Save a sender with a connection, then send one test to an inbox you can check.</p>
            <div className={row}>
                <Field label="Saved sender"><select className={input} value={selected} onChange={e => setSenderId(e.target.value)}>
                    {!testable.length && <option value="">No connected sender</option>}
                    {testable.map(sender => <option key={sender.id} value={sender.id}>{sender.from}</option>)}
                </select></Field>
                <Field label="Test recipient"><input className={input} type="email" value={recipient} required onChange={e => setRecipient(e.target.value)} /></Field>
            </div>
            {draft && <p className="text-sm text-gray-600">Save your changes before testing.</p>}
            <button type="submit" className={primary} disabled={!selected || !!draft || test.isPending}>{test.isPending ? "Sending…" : "Send test email"}</button>
            {test.isError && <p role="alert" className="text-sm text-red-700">{errorText(test.error)}</p>}
            {result && <p role="status" className="text-sm text-gray-700">{deliveryStatus[result.status]} {errorLabels[result.errorCode]}</p>}
        </form>

        <section className={card + " space-y-3"}>
            <h3 className="font-bold text-gray-900">Recent email tests</h3>
            {saved?.attempts?.length ? <ul className="divide-y divide-gray-100 text-sm">
                {saved.attempts.map(attempt => <li key={attempt._id} className="py-2">
                    {providers[attempt.provider] || "Unconfigured"} · {attempt.status} · {new Date(attempt.createdAt).toLocaleString()}
                </li>)}
            </ul> : <p className="text-sm text-gray-600">No email tests recorded yet.</p>}
        </section>
    </section>;
}
