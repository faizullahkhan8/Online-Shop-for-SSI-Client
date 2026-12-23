import { Link, useSearchParams } from "react-router-dom";
import { useNotificationSettings } from "../api/hooks/settings.api";
import SmsTemplatesPage from "../Pages/Admin/SmsTemplatesPage";
import EmailTemplatesPanel from "./EmailTemplatesPanel";

export default function TemplatesSettingsPanel({ active }) {
    const [params, setParams] = useSearchParams();
    const section = params.get("channel") === "sms" ? "sms" : "email";
    const { query, save, test } = useNotificationSettings(active);
    const data = query.data;
    const selected = params.get("event");
    const event = data && Object.hasOwn(data.events, selected) ? selected : "REGISTRATION_OTP";
    const overrides = Object.entries(data?.rules ?? {}).filter(([, rule]) =>
        rule.steps.some(step => step.channel === "sms" && step.message));
    const busy = save.isPending || test.isPending;

    return <section className="min-w-0 space-y-4 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
        <header>
            <h2 className="text-lg font-bold text-gray-900">Message templates</h2>
            <p className="text-sm text-gray-600">Manage the messages your customers receive by SMS and email.</p>
        </header>
        <nav aria-label="Template channel" className="flex flex-wrap gap-2">
            {["sms", "email"].map(channel => <Link key={channel}
                to={`?tab=templates&channel=${channel}${selected ? `&event=${encodeURIComponent(selected)}` : ""}`}
                aria-current={section === channel ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-semibold ${section === channel
                    ? "border-primary-dark bg-primary-dark text-white" : "border-gray-300 text-primary-dark hover:bg-gray-50"}`}>
                {channel === "sms" ? "SMS" : "Email"}
            </Link>)}
        </nav>
        <div hidden={section !== "sms"} className="space-y-4">
            {overrides.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <p>These events use a custom SMS message in Notifications.</p>
                <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {overrides.map(([key]) => <li key={key}><Link className="underline" to={`?tab=notifications&event=${encodeURIComponent(key)}`}>
                        {data.events[key]?.label ?? key}
                    </Link></li>)}
                </ul>
            </div>}
            <SmsTemplatesPage active={active && section === "sms"} />
        </div>
        <div hidden={section !== "email"} className="space-y-4">
            {query.isError && <p role="alert" className="text-sm text-red-800">Could not load email templates. <button type="button" className="underline" onClick={() => query.refetch()}>Try again</button></p>}
            {!data && !query.isError && active && <p role="status" className="text-sm text-gray-600">Loading email templates…</p>}
            {data && <>
                <label className="block max-w-md space-y-1 text-sm font-semibold">Email event
                    <select value={event} disabled={busy} className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base"
                        onChange={change => {
                            save.reset();
                            test.reset();
                            setParams(previous => {
                                const next = new URLSearchParams(previous);
                                next.set("event", change.target.value);
                                return next;
                            });
                        }}>
                        {Object.entries(data.events).map(([key, definition]) => <option key={key} value={key}>{definition.label}</option>)}
                    </select>
                </label>
                <EmailTemplatesPanel key={event} event={event} active={active && section === "email"} data={data} save={save} test={test} reload={query.refetch} />
            </>}
        </div>
    </section>;
}
