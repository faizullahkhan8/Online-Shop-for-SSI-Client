import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, ShieldCheck, X } from "lucide-react";
import apiClient from "../../api/apiClient";
import { useDialog } from "../../hooks/useDialog";

const inputClass = "min-h-11 w-full rounded-xl border border-gray-300 bg-gray-50 px-3 text-base text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25";
const linkClass = "inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary-dark hover:underline disabled:opacity-50";
const countdown = (deadline) => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

export default function PasswordRecoveryModal({ channel = "sms", onClose, onBack, onReset }) {
    const emailChannel = channel === "email";
    const contactLabel = emailChannel ? "email address" : "mobile number";
    const copy = {
        phone: ["Recover your account", `Enter the ${contactLabel} you verified with your account.`],
        code: ["Enter your code", `If this ${contactLabel} can be used for recovery, a 6-digit code will arrive by ${emailChannel ? "email" : "SMS"}. The code expires in 5 minutes.`],
        password: ["Set a new password", "Choose a new password for your account, then log in to continue."],
    };
    const panel = useRef(null);
    const firstField = useRef(null);
    const [step, setStep] = useState("phone");
    const [phone, setPhone] = useState("");
    const [otp, setOtp] = useState("");
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [challengeId, setChallengeId] = useState("");
    const [resetToken, setResetToken] = useState("");
    const [resendAt, setResendAt] = useState(0);
    const [seconds, setSeconds] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [status, setStatus] = useState("");
    useDialog(true, onClose, panel);

    useEffect(() => {
        firstField.current?.focus({ preventScroll: true });
    }, [step]);

    useEffect(() => {
        if (step !== "code" || !resendAt) return;
        const timer = setInterval(() => setSeconds(countdown(resendAt)), 1000);
        return () => clearInterval(timer);
    }, [resendAt, step]);

    const applyCooldown = (wait) => {
        setSeconds(wait);
        setResendAt(Date.now() + wait * 1000);
    };

    const run = async (action) => {
        if (busy) return;
        setBusy(true);
        setError("");
        setStatus("");
        try {
            await action();
        } catch (err) {
            const retryAfter = Number(err.response?.headers?.["retry-after"]);
            if (err.response?.status === 429 && retryAfter > 0) applyCooldown(retryAfter);
            setError(err.response?.data?.message || "We couldn't connect. Please try again.");
        } finally {
            setBusy(false);
        }
    };

    const sendCode = () => run(async () => {
        const { data } = await apiClient.post("/users/password-recovery/request", { [emailChannel ? "email" : "phone"]: phone.trim() });
        setChallengeId(data.challengeId);
        applyCooldown(data.resendAfter);
        setOtp("");
        setStatus(data.message);
        setStep("code");
    });

    const verifyCode = () => run(async () => {
        const { data } = await apiClient.post("/users/password-recovery/verify", { challengeId, otp });
        setResetToken(data.resetToken);
        setStep("password");
    });

    const savePassword = () => run(async () => {
        if (password !== confirmation) {
            setError("Passwords do not match.");
            return;
        }
        if (password.trim().length < 8 || new TextEncoder().encode(password).length > 72) {
            setError("Use at least 8 characters and no more than 72 bytes for your password.");
            return;
        }
        const { data } = await apiClient.post("/users/password-recovery/reset", { challengeId, resetToken, password });
        onReset(data.identifier ?? data.phone);
    });

    const startOver = () => {
        setError("");
        setStatus("");
        setOtp("");
        setPassword("");
        setConfirmation("");
        setChallengeId("");
        setResetToken("");
        setStep("phone");
    };

    const [title, description] = copy[step];
    const submit = { phone: sendCode, code: verifyCode, password: savePassword }[step];
    const buttonLabel = { phone: "Send code", code: "Verify code", password: "Reset password" }[step];

    return createPortal(
        <div className="fixed inset-0 z-[1001] flex items-center justify-center p-4 sm:p-6">
            <div data-dialog-backdrop="" aria-hidden="true" className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
            <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="recovery-title" tabIndex={-1}
                className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
                <button type="button" aria-label="Close account recovery" onClick={onClose}
                    className="absolute right-4 top-4 flex size-11 items-center justify-center rounded-full bg-gray-50 text-gray-600 hover:bg-gray-100">
                    <X size={18} aria-hidden="true" />
                </button>
                <div className="mb-6 text-center">
                    <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-primary-pale text-primary">
                        <ShieldCheck size={28} aria-hidden="true" />
                    </div>
                    <h2 id="recovery-title" className="text-2xl font-black tracking-tight text-gray-900">{title}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-gray-600">{description}</p>
                </div>

                <form className="space-y-4" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); submit(); }}>
                    {step === "phone" && (
                        <label className="block space-y-1.5 text-sm font-bold text-gray-700">
                            <span>{emailChannel ? "Email address" : "Mobile number"}</span>
                            <input ref={firstField} className={inputClass} type={emailChannel ? "email" : "tel"} autoComplete={emailChannel ? "email" : "tel"} required
                                disabled={busy} maxLength={emailChannel ? 254 : 40} value={phone} onChange={(event) => setPhone(event.target.value)} />
                        </label>
                    )}
                    {step === "code" && (
                        <label className="block space-y-1.5 text-sm font-bold text-gray-700">
                            <span>Verification code</span>
                            <input ref={firstField} className={inputClass} inputMode="numeric" autoComplete="one-time-code" required
                                disabled={busy} pattern="[0-9]{6}" maxLength={6} value={otp}
                                onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} />
                        </label>
                    )}
                    {step === "password" && (
                        <>
                            <label className="block space-y-1.5 text-sm font-bold text-gray-700">
                                <span>New password</span>
                                <input ref={firstField} className={inputClass} type="password" autoComplete="new-password" minLength={8} required
                                    disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} />
                            </label>
                            <label className="block space-y-1.5 text-sm font-bold text-gray-700">
                                <span>Confirm new password</span>
                                <input className={inputClass} type="password" autoComplete="new-password" minLength={8} required
                                    disabled={busy} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
                            </label>
                        </>
                    )}
                    {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
                    <span role="status" className="sr-only">{status}</span>
                    <button type="submit" disabled={busy}
                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-bold text-white hover:bg-primary-dark disabled:opacity-50">
                        {busy && <Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                        {buttonLabel}
                    </button>
                </form>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
                    <button type="button" className={linkClass} disabled={busy} onClick={onBack}>
                        <ArrowLeft size={16} aria-hidden="true" /> Back to login
                    </button>
                    {step === "code" && (
                        <button type="button" className={linkClass} disabled={busy || seconds > 0} onClick={sendCode}>
                            {seconds > 0 ? `Resend in ${seconds}s` : "Resend code"}
                        </button>
                    )}
                </div>
                {step !== "phone" && (
                    <button type="button" className={linkClass} disabled={busy} onClick={startOver}>
                        {step === "code" ? `Change ${contactLabel}` : "Request a new code"}
                    </button>
                )}
                <p className="mt-2 text-sm text-gray-600">
                    Can’t recover your account? <Link to="/contact-us" onClick={onClose} className="font-bold text-primary-dark underline">Contact support</Link>.
                </p>
            </div>
        </div>,
        document.body,
    );
}
