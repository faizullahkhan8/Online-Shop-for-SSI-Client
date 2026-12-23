import { useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, Loader2 } from "lucide-react";

const statusMessages = {
    required: "These items need a prescription. Upload a clear image for pharmacy review.",
    rejected: "Your previous prescription was rejected. Upload a new image for review.",
    pending: "Your prescription is awaiting pharmacy review. Refresh the status here when it has been reviewed.",
    approved: "Your prescription is approved for these items and quantities. You can continue to place your order.",
};

export default function CheckoutPrescriptionNotice({ status, upload, items, userId }) {
    const fileId = useId();
    const uploadLock = useRef(false);
    const [file, setFile] = useState(null);
    const [error, setError] = useState("");
    const result = status.data;
    const checking = status.isFetching || (status.isPending && !status.isPaused);
    if (!status.isError && !checking && !status.isPaused && result?.status === "not_required") return null;
    const canUpload = status.isSuccess && !status.isPaused && ["required", "rejected"].includes(result?.status);
    const checkFailed = status.isError || status.isPaused || (!checking && !statusMessages[result?.status]);
    const approved = !checking && !checkFailed && result?.status === "approved";
    const stateIcon = checking ? <Loader2 size={18} className="motion-safe:animate-spin" aria-hidden="true" />
        : checkFailed ? <AlertCircle size={18} aria-hidden="true" /> : approved ? <CheckCircle2 size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />;
    const selectFile = event => {
        const selected = event.target.files?.[0] || null;
        setFile(null);
        setError("");
        if (!selected) return;
        if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type) || selected.size > 5 * 1024 * 1024) {
            setError("Choose a JPG, PNG or WebP image up to 5 MB.");
            event.target.value = "";
            return;
        }
        setFile(selected);
    };
    const submit = async () => {
        if (!file || !canUpload || checking || uploadLock.current) return;
        uploadLock.current = true;
        setError("");
        try {
            await upload.mutateAsync({ file, items, userId });
            setFile(null);
        } catch (reason) {
            setError(reason.response?.data?.message || "Could not upload the prescription. Try again.");
            if (reason.response?.status === 409) await status.refetch();
        } finally {
            uploadLock.current = false;
        }
    };

    return <section aria-label="Prescription requirements" className={`mb-4 space-y-3 rounded-xl border p-3 sm:p-4 ${checkFailed || result?.status === "rejected" ? "border-red-200 bg-red-50 text-red-900" : approved ? "border-primary/30 bg-primary-pale/50 text-primary-dark" : "border-gray-200 bg-gray-50 text-gray-900"}`}>
        <h3 className="flex items-center gap-2 text-sm font-semibold">{stateIcon} Prescription requirements</h3>
        <p role={checkFailed && !checking ? "alert" : "status"} className="text-sm leading-relaxed">
            {status.isPaused ? "You're offline. Reconnect and retry the prescription check."
                : checking ? "Checking prescription requirements… This usually takes a few seconds." : status.isError
                ? "Could not check prescription requirements. Retry the check to continue."
                : statusMessages[result?.status] || "Could not verify the prescription status."}
        </p>
        {result?.items?.length > 0 && <ul className="list-disc space-y-1 break-words pl-5 text-sm text-gray-700">
            {result.items.map(item => <li key={item.product + ":" + (item.variantId || "")}>
                {item.name}{item.variantName && " · " + item.variantName} × {item.quantity}
            </li>)}
        </ul>}
        {canUpload && <div className="space-y-2">
            <label htmlFor={fileId} className="block text-sm font-semibold">Prescription image</label>
            <input id={fileId} type="file" accept="image/jpeg,image/png,image/webp" disabled={checking || upload.isPending}
                aria-describedby={`${fileId}-hint`} aria-invalid={Boolean(error) || undefined}
                className="block min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white p-2 text-sm file:mr-2 file:rounded-md file:border-0 file:bg-primary-pale file:px-2 file:py-1.5 file:font-semibold file:text-primary-dark"
                onChange={selectFile} />
            <p id={`${fileId}-hint`} className="break-words text-xs text-gray-600">JPG, PNG or WebP, up to 5 MB.</p>
            <button type="button" onClick={submit} disabled={!file || checking || upload.isPending}
                className="flex min-h-11 w-full items-center justify-center rounded-lg bg-primary-dark px-3 py-2 text-sm font-semibold text-white disabled:bg-gray-200 disabled:text-gray-600">
                {upload.isPending ? "Uploading prescription…" : "Upload for review"}
            </button>
        </div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {(checkFailed || result?.status === "pending") && <button type="button"
            className="min-h-11 rounded-lg border border-current px-3 text-sm font-semibold text-primary-dark disabled:opacity-50"
            disabled={checking || status.isPaused || upload.isPending} onClick={() => status.refetch()}>
            {checkFailed ? "Retry check" : "Refresh status"}
        </button>}
    </section>;
}
