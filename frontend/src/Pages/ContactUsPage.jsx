import { createElement, useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, FileText, Mail, MapPin, Phone, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { useGetHomePage } from "../api/hooks/homePage.api";
import apiClient from "../api/apiClient";
import { usePendingActions } from "../hooks/usePendingActions";
import Button from "../UI/Button";
import { FieldControl, FieldLabel, FormField } from "../UI/FormField";

const emptyForm = { name: "", email: "", subject: "", message: "" };
const fields = [
    { name: "name", label: "Full name", autoComplete: "name", minLength: 2, maxLength: 100 },
    { name: "email", label: "Email address", type: "email", autoComplete: "email", maxLength: 254 },
    { name: "subject", label: "Subject", minLength: 3, maxLength: 140, placeholder: "What can we help with?" },
    { name: "message", label: "Message", as: "textarea", rows: 5, minLength: 10, maxLength: 3000, placeholder: "Tell us a little about your enquiry" },
];

function ContactDetail({ icon, label, value, href }) {
    return (
        <div className="flex gap-3 py-4">
            {createElement(icon, { size: 19, "aria-hidden": true, className: "mt-1 shrink-0 text-primary-dark" })}
            <div className="min-w-0">
                <dt className="text-sm font-semibold text-slate-900">{label}</dt>
                <dd className="mt-1 break-words text-sm leading-relaxed text-slate-700">
                    {href ? <a href={href} className="underline decoration-primary/50 underline-offset-4 hover:decoration-current">{value}</a> : value}
                </dd>
            </div>
        </div>
    );
}

export default function ContactPage() {
    const { data } = useGetHomePage("chrome");
    const contact = data?.sections?.find(section => section.type === "footer")?.config?.contact;
    const email = contact?.email?.trim() || "contact@zadapharmacy.com";
    const phone = contact?.phone?.replace(/[^+\d]/g, "");
    const [form, setForm] = useState(emptyForm);
    const [error, setError] = useState("");
    const [sent, setSent] = useState(false);
    const request = useRef(null);
    const { pending, run } = usePendingActions();
    const busy = Boolean(pending.send);

    const submit = (event) => {
        event.preventDefault();
        if (sent) return;
        void run("send", "Sending…", async () => {
            setError("");
            const payload = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]));
            const snapshot = JSON.stringify(payload);
            try {
                if (request.current?.snapshot !== snapshot) {
                    request.current = { snapshot, key: crypto.randomUUID() };
                }
                await apiClient.post("/contact-enquiries", payload, {
                    headers: { "Idempotency-Key": request.current.key },
                    withCredentials: false,
                });
                setForm(emptyForm);
                setSent(true);
                request.current = null;
            } catch (failure) {
                setError(failure.response?.data?.message || "We couldn’t confirm your message was received. Please try again.");
            }
        });
    };

    return (
        <div className="site-shell py-8 sm:py-12 lg:py-16">
            <header className="rounded-2xl bg-primary-dark px-6 py-8 text-white sm:px-10 sm:py-11">
                <h1 className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">Contact us</h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-primary-pale sm:text-base">
                    Have a question about an order, delivery, or Zada Pharmacy? Send a message to our team.
                </p>
            </header>

            <div className="mt-7 grid items-start gap-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-9">
                <section className="min-w-0 rounded-2xl border border-ui-light bg-white p-5 sm:p-7" aria-labelledby="contact-form-title">
                    <h2 id="contact-form-title" className="text-xl font-bold">Send us a message</h2>
                    <div role="status" className={sent ? "mt-5 rounded-xl bg-primary-pale p-4 text-primary-dark" : "sr-only"}>
                        {sent && <>
                            <p className="flex items-center gap-2 font-bold"><CheckCircle2 size={20} aria-hidden="true" /> Message received</p>
                            <p className="mt-1 text-sm">Our team can reply to the email address you provided.</p>
                        </>}
                        {busy && !sent && "Sending your message…"}
                    </div>
                    {sent ? (
                        <Button variant="outline" className="mt-5" onClick={() => setSent(false)}>Send another message</Button>
                    ) : (
                        <>
                            <p className="mt-1 text-sm leading-relaxed text-slate-600">Include your order number if relevant. Keep passwords, payment details, and medical information out of this form.</p>
                            <form onSubmit={submit} className="mt-5" aria-busy={busy}>
                                <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
                                    {fields.map(({ name, label, ...props }, index) => (
                                        <FormField key={name} className={index > 1 ? "min-w-0 sm:col-span-2" : "min-w-0"}>
                                            <FieldLabel className="mb-1.5 block text-sm font-semibold text-slate-800">{label}</FieldLabel>
                                            <FieldControl
                                                {...props}
                                                name={name}
                                                required
                                                value={form[name]}
                                                onChange={event => setForm(current => ({ ...current, [name]: event.target.value }))}
                                                className="block min-h-11 w-full resize-y rounded-xl border border-gray-300 bg-surface px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus-visible:border-primary-dark focus-visible:outline-2 focus-visible:outline-primary-dark sm:text-sm"
                                            />
                                        </FormField>
                                    ))}
                                </fieldset>
                                {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
                                <Button type="submit" loading={busy} className="mt-5 w-full bg-primary-dark! hover:bg-[#173923]! sm:w-auto sm:min-w-44">
                                    {!busy && <Send size={16} aria-hidden="true" />} {busy ? pending.send : "Send message"}
                                </Button>
                            </form>
                        </>
                    )}
                </section>
                <aside className="rounded-2xl border border-ui-light bg-white p-5 sm:p-6" aria-labelledby="contact-details-title">
                    <h2 id="contact-details-title" className="text-lg font-bold">Contact details</h2>
                    <dl className="mt-2 divide-y divide-ui-light">
                        <ContactDetail icon={Mail} label="Email" value={email} href={`mailto:${encodeURIComponent(email).replace("%40", "@")}`} />
                        {phone && <ContactDetail icon={Phone} label="Call us" value={contact.phone} href={`tel:${phone}`} />}
                        {contact?.address && <ContactDetail icon={MapPin} label="Visit us" value={contact.address} />}
                    </dl>
                    <Link to="/upload-prescription" className="mt-3 flex items-center gap-3 rounded-xl bg-primary-pale px-4 py-3 text-sm font-bold text-primary-dark hover:underline focus-visible:outline-2 focus-visible:outline-primary-dark">
                        <FileText size={18} aria-hidden="true" />
                        Upload a prescription
                        <ArrowUpRight size={16} className="ml-auto shrink-0" aria-hidden="true" />
                    </Link>
                </aside>
            </div>
        </div>
    );
}
