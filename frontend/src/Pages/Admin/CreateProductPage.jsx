import { useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "../../api/apiClient";
import { useGetAllCategories } from "../../api/hooks/category.api";
import { useGetAllVendors } from "../../api/hooks/vendor.api";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import Button from "../../UI/Button";
import ProductCombinationEditor, { catalogField } from "../../Components/Admin/ProductCombinationEditor";
import Section, { productSectionStyle as sectionStyle } from "../../Components/Admin/ProductFormSection";
import ProductAdditionalDetails from "../../Components/Admin/ProductAdditionalDetails";
import ProductDraftImages from "../../Components/Admin/ProductDraftImages";
import StockAdjustmentModal from "../../Components/Admin/StockAdjustmentModal";
import { getImageUrl } from "../../utils/imageHelper";

const emptyDraft = { mode: "simple", name: "", category: "", vendor: "", description: "", slug: "", productType: "", badges: [], details: [], requiresPrescription: null,
    sku: "", price: "", options: [], optionInputs: null, variants: [], imageIds: [], coverId: "" };
const endpoint = "/products/drafts";
const blankError = { field: "", message: "" };

function Review({ value, uploaded, category }) {
    const cover = uploaded.find(item => item.assetId === value.coverId);
    const rows = value.mode === "simple" ? [{ optionValues: ["Simple product"], sku: value.sku, price: value.price, active: true }] : value.variants;
    return <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
            {cover && <img className="size-16 rounded-lg bg-gray-50 object-contain" src={getImageUrl(cover.image.url)} alt="Storefront cover" />}
            <div className="min-w-0 break-words"><p className="font-semibold">{value.name || "Product name required"}</p><p>{category || "Category required"} · {value.imageIds.length} images</p></div>
        </div>
        <p>{value.requiresPrescription === null ? "Choose a prescription setting" : value.requiresPrescription ? "Prescription required" : "Prescription not required"}</p>
        {rows.length === 0 && <p>Select the combinations you sell.</p>}
        <ul className="divide-y divide-gray-100">{rows.map(row => <li key={JSON.stringify(row.optionValues)} className="flex flex-wrap justify-between gap-2 py-2">
            <span className="min-w-0 break-words">{row.optionValues.join(" / ")} · {row.sku || "SKU required"}
                {row.imageIds?.length > 0 && <span className="block text-gray-600">{row.imageIds.map((id, index) => `Image ${value.imageIds.indexOf(id) + 1}${index === 0 ? " (Main)" : ""}`).join(", ")}</span>}
            </span>
            <span>{row.price !== "" ? `PKR ${row.price}` : "Price required"}{row.active ? "" : " · Inactive"}</span>
        </li>)}</ul>
        <p className="text-gray-600">Published SKUs start with zero stock. Receive stock after publishing to make them available.</p>
    </div>;
}

function DraftEditor({ initial, ownerId }) {
    const client = useQueryClient();
    const [draftId] = useState(() => initial?._id || crypto.randomUUID());
    const revision = useRef(initial?.revision ?? 0);
    const lock = useRef(false);
    const attemptedPublish = useRef(false);
    const [value, setValue] = useState(initial?.data ?? emptyDraft);
    const [uploaded, setUploaded] = useState(initial?.uploads ?? []);
    const [pending, setPending] = useState([]);
    const [busy, setBusy] = useState("");
    const [notice, setNotice] = useState("");
    const [error, setError] = useState(blankError);
    const [published, setPublished] = useState(initial?.productId ?? null);
    const [showStock, setShowStock] = useState(false);
    const { data: categoriesData } = useGetAllCategories();
    const { data: vendorsData } = useGetAllVendors();
    const categories = categoriesData?.categories ?? [];
    const vendors = vendorsData?.vendors ?? [];
    const draftListKey = ["product-drafts", ownerId];
    const drafts = useQuery({ queryKey: draftListKey, queryFn: async () => (await apiClient.get(endpoint)).data.drafts });

    const update = patch => { setValue(previous => ({ ...previous, ...patch })); setNotice(""); };
    const save = async data => {
        const result = await apiClient.put(`${endpoint}/${draftId}`, { revision: revision.current, data });
        revision.current = result.data.draft.revision;
        void client.invalidateQueries({ queryKey: draftListKey });
        return revision.current;
    };
    const act = async (label, action) => {
        if (lock.current) return;
        lock.current = true;
        setBusy(label);
        setError(blankError);
        setNotice("");
        try { await action(); }
        catch (failure) { setError({ field: failure.response?.data?.field ?? "", message: failure.response?.data?.message || failure.message || "The request could not be completed. Try again." }); }
        finally { lock.current = false; setBusy(""); }
    };
    const finishPublish = productId => {
        setPublished(productId);
        void client.invalidateQueries({ queryKey: ["products"] });
        void client.invalidateQueries({ queryKey: draftListKey });
    };
    const publish = () => act("Publishing…", async () => {
        if (attemptedPublish.current) {
            const { data } = await apiClient.get(`${endpoint}/${draftId}`);
            if (data.draft.productId) { finishPublish(data.draft.productId); return; }
        }
        if (pending.length) { setError({ field: "images", message: "Retry or remove failed image uploads before publishing." }); return; }
        const savedRevision = await save(value);
        attemptedPublish.current = true;
        try {
            const result = await apiClient.post(`${endpoint}/${draftId}/publish`, { revision: savedRevision });
            finishPublish(result.data.productId);
        } catch (failure) {
            if (failure.response?.status >= 400 && failure.response.status < 500) attemptedPublish.current = false;
            throw failure;
        }
    });
    const uploadEntries = entries => act("Uploading images…", async () => {
        if (value.imageIds.length + entries.length > 5) { setError({ field: "images", message: "Choose up to five gallery images." }); return; }
        const entryIds = new Set(entries.map(entry => entry.id));
        setPending(items => [...items.filter(item => !entryIds.has(item.id)), ...entries.map(entry => ({ ...entry, error: "" }))]);
        try { await save(value); }
        catch (failure) {
            setPending(items => items.map(item => entryIds.has(item.id) ? { ...item, error: "Draft save failed. Retry this image." } : item));
            throw failure;
        }
        let next = value;
        for (const entry of entries) {
            try {
                const form = new FormData();
                form.append("image", entry.file);
                const { data: asset } = await apiClient.put(`${endpoint}/${draftId}/images/${entry.id}`, form, { headers: { "Content-Type": "multipart/form-data" } });
                setUploaded(items => [...items.filter(item => item.assetId !== asset.assetId), asset]);
                const imageIds = next.imageIds.includes(asset.assetId) ? next.imageIds : [...next.imageIds, asset.assetId];
                next = { ...next, imageIds, coverId: next.coverId || asset.assetId };
                setValue(next);
                setPending(items => items.filter(item => item.id !== entry.id));
            } catch (failure) {
                setPending(items => items.map(item => item.id === entry.id ? { ...item, error: failure.response?.data?.message || "Upload failed. Retry this image." } : item));
            }
        }
        if (next !== value) await save(next);
    });
    const upload = files => {
        if (files.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
            setError({ field: "images", message: "Choose JPG, PNG or WebP images up to 5 MB each." }); return;
        }
        return uploadEntries(files.map(file => ({ id: crypto.randomUUID(), file })));
    };
    const fieldError = key => error.field === key && <span className="mt-1 block text-sm text-red-700">{error.message}</span>;
    const field = (key, label, input = {}) => <label className="block min-w-0 text-sm font-medium">{label}
        <input className={catalogField} value={value[key]} onChange={event => update({ [key]: event.target.value })} aria-invalid={error.field === key || undefined} {...input} />
        {fieldError(key)}
    </label>;

    if (published) return <div className={sectionStyle}>
        <h1 className="font-display text-2xl font-semibold">Product published</h1>
        <p className="break-words text-gray-700">{value.name} is in the catalog.</p>
        <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setShowStock(true)}>Receive opening stock</Button>
            <Link className="font-semibold text-primary-dark underline" to={`/admin-dashboard/products/${published}/edit`}>Edit product</Link>
            <Link className="font-semibold text-primary-dark underline" to="/admin-dashboard/products">All products</Link>
        </div>
        {showStock && <StockAdjustmentModal productId={published} opening onClose={() => setShowStock(false)} onAdjusted={() => { setShowStock(false); setNotice("Stock received."); }} />}
        {notice && <p role="status" className="text-sm text-primary-dark">{notice}</p>}
    </div>;

    return <div className="mx-auto max-w-6xl space-y-5">
        <header className="space-y-2"><Link className="inline-flex min-h-11 items-center font-semibold text-primary-dark" to="/admin-dashboard/products">Back to products</Link>
            <h1 className="font-display text-3xl font-semibold">Add product</h1>
            <nav aria-label="Product sections" className="flex flex-wrap gap-3 text-sm font-semibold text-primary-dark">
                <a href="#product-details">Product details</a>{value.mode === "variants" && <a href="#variants">Variants and pricing</a>}<a href="#images">Images</a><a href="#review">Review</a>
            </nav>
        </header>
        {!!drafts.data?.length && <details className={sectionStyle}><summary className="cursor-pointer font-semibold">Saved drafts ({drafts.data.length})</summary>
            <ul className="space-y-2">{drafts.data.map(draft => <li key={draft._id}><Link className="break-words font-medium text-primary-dark underline" to={`?draft=${draft._id}`}>{draft.data?.name || "Untitled product"}</Link></li>)}</ul>
        </details>}
        <fieldset disabled={Boolean(busy)} className="min-w-0 space-y-5" aria-busy={Boolean(busy)}>
            <Section id="product-details" title="Product details">
                <fieldset className="flex flex-wrap gap-4 text-sm font-medium"><legend className="mb-2">Product type</legend>
                    {[["simple", "Simple product"], ["variants", "Product with variants"]].map(([mode, label]) => <label key={mode} className="inline-flex min-h-11 items-center gap-2">
                        <input type="radio" name="product-mode" checked={value.mode === mode} onChange={() => update({ mode })} />{label}
                    </label>)}
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                    {field("name", "Product name", { maxLength: 160 })}
                    <div className="text-sm font-medium"><label htmlFor="draft-category">Category</label><select id="draft-category" className={catalogField} value={value.category} onChange={event => update({ category: event.target.value })}><option value="">Choose category</option>{categories.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select>{fieldError("category")}</div>
                    <div className="text-sm font-medium"><label htmlFor="draft-vendor">Vendor (optional)</label><select id="draft-vendor" className={catalogField} value={value.vendor} onChange={event => update({ vendor: event.target.value })}><option value="">No vendor</option>{vendors.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select>{fieldError("vendor")}</div>
                    <div className="text-sm font-medium"><label htmlFor="draft-prescription">Prescription required</label><select id="draft-prescription" className={catalogField} value={value.requiresPrescription === null ? "" : String(value.requiresPrescription)} onChange={event => update({ requiresPrescription: event.target.value === "" ? null : event.target.value === "true" })}><option value="">Choose requirement</option><option value="false">No</option><option value="true">Yes</option></select>{fieldError("requiresPrescription")}</div>
                    {value.mode === "simple" && <>{field("sku", "SKU", { maxLength: 64 })}{field("price", "PKR price", { inputMode: "decimal", maxLength: 24 })}</>}
                </div>
                <ProductAdditionalDetails product={value} onChange={(key, entry) => update({ [key]: entry })} busy={busy} error={error} descriptionLimit={12000} />
            </Section>
            {value.mode === "variants" && <Section id="variants" title="Variants and pricing"><ProductCombinationEditor value={value} update={update} error={error} />{fieldError("options")}{fieldError("variants")}</Section>}
            <Section id="images" title="Images"><ProductDraftImages value={value} update={update} uploaded={uploaded} pending={pending} upload={upload} retry={entry => uploadEntries([entry])} removePending={id => setPending(items => items.filter(item => item.id !== id))} busy={Boolean(busy)} error={error} />{fieldError("images")}</Section>
            <Section id="review" title="Review and publish"><Review value={value} uploaded={uploaded} category={categories.find(item => item._id === value.category)?.name} /></Section>
        </fieldset>
        <footer className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            {error.message && <p role="alert" className="text-sm text-red-700">{error.field.startsWith("variants.") ? `Variant ${Number(error.field.split(".")[1]) + 1}: ` : ""}{error.message}</p>}
            {(notice || busy) && <p role="status" className="text-sm text-gray-700">{busy || notice}</p>}
            <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={Boolean(busy)} loading={busy === "Saving draft…"} onClick={() => act("Saving draft…", async () => { await save(value); setNotice("Draft saved."); })}>Save draft</Button>
                <Button disabled={Boolean(busy)} loading={busy === "Publishing…"} onClick={publish}>Publish product</Button>
                {revision.current > 0 && <Link className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-primary-dark underline" to={`?draft=${draftId}`}>Open saved draft</Link>}
            </div>
        </footer>
    </div>;
}

export default function CreateProductPage() {
    const ownerId = useSelector(state => state.auth.user?._id ?? state.auth.user?.id);
    const [params] = useSearchParams();
    const id = params.get("draft");
    const query = useQuery({ queryKey: ["product-draft", ownerId, id], enabled: Boolean(id), staleTime: 0, refetchOnMount: "always",
        queryFn: async () => (await apiClient.get(`${endpoint}/${encodeURIComponent(id)}`)).data.draft });
    if (id && (query.isPending || query.isFetching && !query.isFetchedAfterMount)) return <PageLoading variant="form" />;
    if (id && query.isError) return <QueryError message="Could not open this draft." onRetry={query.refetch} />;
    return <DraftEditor key={`${ownerId}:${id || "new"}`} ownerId={ownerId} initial={id ? query.data : null} />;
}
