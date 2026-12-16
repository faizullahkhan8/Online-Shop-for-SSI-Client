import { useId, useRef, useState } from "react";
import { uploadHomePageImage } from "../../api/hooks/homePage.api.js";
import { getImageUrl } from "../../utils/imageHelper";

const fileTypes = ["image/jpeg", "image/png", "image/webp"];
const maxBytes = 5 * 1024 * 1024;

export default function SingleMidBannerImageField({ image, onChange, onUploadState, saving }) {
    const id = useId();
    const busy = useRef(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState("");

    async function chooseFile(event) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file || busy.current || saving) return;
        if (!fileTypes.includes(file.type) || file.size > maxBytes) {
            setError("Choose a static JPG, PNG or WebP image up to 5 MB.");
            return;
        }

        setError("");
        busy.current = true;
        setUploading(true);
        onUploadState(true);
        try {
            const result = await uploadHomePageImage(file);
            if (!result.success || !result.url || !result.fileId) throw new Error("Incomplete image upload");
            onChange(result.url, result.fileId);
        } catch (error) {
            setError(error.response?.data?.message || "Could not upload the banner image. Try again.");
        } finally {
            busy.current = false;
            setUploading(false);
            onUploadState(false);
        }
    }

    return (
        <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4" aria-busy={uploading}>
            <label htmlFor={id} className="mb-2 block text-xs font-semibold text-gray-700">Full-width banner image</label>
            <input id={id} type="text" disabled={uploading || saving} value={image || ""} placeholder="https://…"
                onChange={event => { setError(""); onChange(event.target.value, ""); }}
                className="mb-2 min-h-11 w-full rounded-lg border border-gray-300 px-3 text-sm"
            />
            <label className="flex min-h-11 items-center text-sm font-semibold text-gray-700">
                <span className="sr-only">Upload banner image</span>
                <input type="file" disabled={uploading || saving} accept={fileTypes.join(",")} onChange={chooseFile}
                    aria-describedby={id + "-help"}
                    className="w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-primary-pale file:px-3 file:py-2 file:font-semibold file:text-primary-dark"
                />
            </label>
            <p id={id + "-help"} className="mt-2 text-xs text-gray-600">1200 × 350 px recommended. Static JPG, PNG or WebP up to 5 MB.</p>
            {uploading && <p role="status" className="mt-2 text-sm text-gray-600">Uploading image…</p>}
            {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
            {image && (
                <div className="mt-3">
                    <img src={getImageUrl(image)} alt="Banner image preview" className="max-h-24 max-w-full rounded-lg object-contain" />
                    <button type="button" disabled={uploading || saving} onClick={() => { setError(""); onChange("", ""); }}
                        className="mt-1 min-h-11 text-sm font-semibold text-red-700 underline">Remove image</button>
                </div>
            )}
        </div>
    );
}
