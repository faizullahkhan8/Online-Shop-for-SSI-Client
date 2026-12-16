import { useId, useRef, useState } from "react";

const statusMessages = {
    required: "Upload a prescription for the items below.",
    rejected: "The previous prescription was rejected. Upload a new image for review.",
    pending: "Your prescription is awaiting pharmacy review.",
    approved: "Your prescription is approved for these items and quantities.",
};

export default function CheckoutPrescriptionNotice({ status, upload, items, userId }) {
    const fileId = useId();
    const uploadLock = useRef(false);
    const [file, setFile] = useState(null);
    const [error, setError] = useState("");
    const result = status.data;
    if (!status.isError && result?.status === "not_required") return null;

    const canUpload = status.isSuccess && ["required", "rejected"].includes(result.status);
    const checking = status.isFetching || status.isPending;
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

    return <section aria-label="Prescription requirements" className="mb-5 space-y-3 rounded-xl bg-white p-4 text-gray-900">
        <h3 className="font-bold">Prescription</h3>
        <p role="status" className="text-sm">
            {checking ? "Checking prescription requirements…" : status.isError
                ? status.error.response?.data?.message || "Could not check prescription requirements."
                : statusMessages[result?.status] || "Could not verify the prescription status."}
        </p>
        {result?.items?.length > 0 && <ul className="list-disc pl-5 text-sm text-gray-700">
            {result.items.map(item => <li key={item.product + ":" + (item.variantId || "")}>
                {item.name}{item.variantName && " · " + item.variantName} × {item.quantity}
            </li>)}
        </ul>}
        {canUpload && <div className="space-y-2">
            <label htmlFor={fileId} className="block text-sm font-semibold">Prescription image</label>
            <input id={fileId} type="file" accept="image/jpeg,image/png,image/webp" disabled={upload.isPending}
                className="block w-full text-sm" onChange={event => { setFile(event.target.files?.[0] || null); setError(""); }} />
            <button type="button" onClick={submit} disabled={!file || checking || upload.isPending}
                className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {upload.isPending ? "Uploading prescription…" : "Upload for review"}
            </button>
        </div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {(status.isError || result?.status === "pending") && <button type="button"
            className="py-1 text-sm font-semibold text-primary-dark underline"
            disabled={checking || upload.isPending} onClick={() => status.refetch()}>
            {status.isError ? "Retry check" : "Refresh status"}
        </button>}
    </section>;
}
