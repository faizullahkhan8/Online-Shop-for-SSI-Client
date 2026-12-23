import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "../api/apiClient";

export default function ProfileEmailVerification({ userId, query, onVerified }) {
    const client = useQueryClient();
    const send = useMutation({ mutationFn: async () => (await apiClient.post("/users/profile-email/send")).data });
    const verify = useMutation({
        mutationFn: async otp => (await apiClient.post("/users/profile-email/verify", { otp })).data,
        onSuccess: () => {
            onVerified();
            client.invalidateQueries({ queryKey: ["promotion-preferences", userId] });
        },
    });
    const [otp, setOtp] = useState("");
    const [requested, setRequested] = useState(false);
    const busy = send.isPending || verify.isPending;
    const button = "min-h-11 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-primary-dark hover:bg-gray-50 disabled:opacity-50";
    if (query.data?.verified) return null;
    if (query.isError) return <button type="button" className={button} onClick={() => query.refetch()}>Reload email verification</button>;
    if (!query.data?.available) return null;
    const error = verify.error ?? send.error;
    return <div className="space-y-2">
        <p className="text-sm text-gray-600">Verify your email to use it for account updates and recovery.</p>
        <div className="flex flex-wrap items-end gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => {
                verify.reset();
                send.mutate(undefined, { onSuccess: () => { setOtp(""); setRequested(true); } });
            }}>{send.isPending ? "Sending…" : requested ? "Resend code" : "Send verification code"}</button>
            {requested && <label className="text-sm font-medium text-gray-800">
                <span className="block">Six-digit code</span>
                <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp}
                    className="min-h-11 w-36 rounded-lg border border-gray-300 px-3"
                    onChange={event => setOtp(event.target.value.replace(/\D/g, ""))} />
            </label>}
            {requested && <button type="button" className={button} disabled={busy || otp.length !== 6}
                onClick={() => verify.mutate(otp)}>{verify.isPending ? "Verifying…" : "Verify email"}</button>}
        </div>
        {send.data && !error && <p role="status" className="text-sm text-gray-700">{send.data.message}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error.response?.data?.message || "Could not complete email verification."}</p>}
    </div>;
}
