import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    useCollectionEditor, useCollections, useSaveCollection, useUploadCollectionCover,
} from "../../api/hooks/collection.api";
import ProductSelector from "../../Components/Admin/ProductSelector";
import { getImageUrl } from "../../utils/imageHelper";

const root = "/admin-dashboard/products/collections";
const field = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary-dark";
const secondary = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50";
const primary = "inline-flex min-h-11 items-center justify-center rounded-lg bg-primary-dark px-4 text-sm font-semibold text-white hover:bg-primary disabled:opacity-50";
const labelClass = "mb-1.5 block text-sm font-semibold text-gray-900";
const visibility = { draft: "Draft", link: "Share link only", discoverable: "Discoverable" };
const initial = { title: "", slug: "", curator: "", description: "", coverImage: "", visibility: "draft" };
const formValues = collection => Object.fromEntries(Object.entries(initial).map(([key, value]) => [key, collection?.[key] ?? value]));
const errorText = error => error.response?.data?.message || "Could not complete the request. Please retry.";

export function CollectionsPage() {
    const query = useCollections(true);
    return <div className="space-y-5 p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <h1 className="text-2xl font-bold text-gray-900">Product collections</h1>
                <p className="mt-1 text-sm text-gray-600">Group products for clinics, brands and campaigns.</p>
            </div>
            <Link to={root + "/new"} className={primary}>New collection</Link>
        </header>
        {query.isPending ? <p role="status">Loading collections…</p> : query.isError ?
            <div role="alert" className="rounded-xl bg-white p-4">Could not load collections. <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => query.refetch()}>Retry</button></div>
            : query.data.collections.length ? <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
                {query.data.collections.map(item => <li key={item._id} className="flex flex-wrap items-center justify-between gap-2 p-4 sm:gap-4">
                    <div className="min-w-0">
                        <Link to={root + "/" + item._id} className="block break-words font-semibold text-primary-dark hover:underline">{item.title}</Link>
                        <p className="mt-1 text-sm text-gray-600">{item.productCount} {item.productCount === 1 ? "product" : "products"}{item.curator && " · " + item.curator}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700">{visibility[item.visibility]}</span>
                        <Link to={"/admin-dashboard/products?collection=" + item._id} className={secondary}>Filter products</Link>
                    </div>
                </li>)}
            </ul> : <p className="rounded-xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-700">No collections yet. Create one to start selecting products.</p>}
    </div>;
}

export function CollectionEditorPage() {
    const { id } = useParams();
    const query = useCollectionEditor(id);
    if (id && query.isPending) return <p role="status" className="p-6">Loading collection…</p>;
    if (id && !query.data) return <div className="space-x-3 p-6">
        <span role="alert">Could not load this collection.</span>
        <button type="button" className={secondary} onClick={() => query.refetch()}>Retry</button>
        <Link to={root} className={secondary}>Back to collections</Link>
    </div>;
    return <CollectionEditor key={id || "new"} collection={query.data?.collection} reload={query.refetch} />;
}

function CollectionEditor({ collection, reload }) {
    const [values, setValues] = useState(() => formValues(collection));
    const [selected, setSelected] = useState(() => collection?.products || []);
    const [revision, setRevision] = useState(collection?.__v);
    const [preview, setPreview] = useState(false);
    const [picker, setPicker] = useState(false);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState(null);
    const saving = useRef(false);
    const uploading = useRef(false);
    const coverInput = useRef(null);
    const navigate = useNavigate();
    const save = useSaveCollection();
    const cover = useUploadCollectionCover();
    const id = collection?._id;
    const link = collection?.visibility !== "draft" && collection?.slug ? "/collections/" + collection.slug : "";
    const change = (key, value) => setValues(previous => ({ ...previous, [key]: value }));

    function load(current) {
        setValues(formValues(current));
        setSelected(current.products);
        setRevision(current.__v);
    }

    function move(index, direction) {
        setSelected(items => {
            const next = [...items];
            [next[index], next[index + direction]] = [next[index + direction], next[index]];
            return next;
        });
    }

    async function submit(event) {
        event.preventDefault();
        if (saving.current || uploading.current) return;
        saving.current = true;
        setError(null);
        setNotice("");
        try {
            const current = await save.mutateAsync({ id, values: { ...values, revision, productIds: selected.map(product => product._id) } });
            load(current);
            setNotice("Collection saved.");
            if (!id) navigate(root + "/" + current._id, { replace: true });
        } catch (failure) {
            setError(failure);
        } finally {
            saving.current = false;
        }
    }

    async function upload(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file || uploading.current || saving.current) return;
        uploading.current = true;
        setNotice("");
        setError(null);
        try { change("coverImage", await cover.mutateAsync(file)); }
        catch (failure) { setError(failure); }
        finally { uploading.current = false; }
    }

    return <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        <Link to={root} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark hover:underline">Back to collections</Link>
        <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{id ? "Edit collection" : "New collection"}</h1>
            {link && <div className="flex flex-wrap gap-2">
                <Link to={link} className={secondary}>Open collection</Link>
                {typeof navigator.clipboard?.writeText === "function" && <button type="button" className={secondary} onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(new URL(link, window.location.origin).href);
                        setNotice("Collection link copied.");
                    } catch { setNotice("Open the collection to copy its link from the address bar."); }
                }}>Copy link</button>}
            </div>}
        </header>

        <button type="button" className={secondary} aria-pressed={preview} onClick={() => setPreview(value => !value)}>
            {preview ? "Back to editing" : "Preview collection"}
        </button>
        {preview ? <section aria-label="Collection preview" className="space-y-5 rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
            <header className="rounded-xl bg-primary-pale p-4">
                {values.coverImage && <img src={getImageUrl(values.coverImage)} alt="" className="mb-3 max-h-40 rounded-lg object-contain" />}
                {values.curator && <p className="mb-1 text-sm text-primary-dark">{values.curator}</p>}
                <h2 className="break-words text-xl font-bold">{values.title || "Collection title"}</h2>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700">{values.description}</p>
            </header>
            {selected.some(item => !item.isArchived) ? <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {selected.filter(item => !item.isArchived).map(item => <li key={item._id} className="min-w-0 rounded-lg border border-gray-200 p-3">
                    <img src={getImageUrl(item.image)} alt="" loading="lazy" className="mb-2 aspect-square w-full rounded object-contain" />
                    <p className="break-words text-sm font-semibold">{item.name}</p>
                    {item.price != null && <p className="mt-1 text-xs text-gray-600">Rs {item.price.toLocaleString()}</p>}
                </li>)}
            </ul> : <p className="text-sm text-gray-600">No available products selected.</p>}
        </section> : <form onSubmit={submit} className="space-y-4">
            <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
                <section aria-label="Collection details" className="grid gap-4 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2 sm:p-6">
                    <label><span className={labelClass}>Title</span><input className={field} required maxLength={120} value={values.title} onChange={event => change("title", event.target.value)} /></label>
                    <label><span className={labelClass}>Doctor or clinic label <span className="font-normal text-gray-600">(optional)</span></span><input className={field} maxLength={120} value={values.curator} onChange={event => change("curator", event.target.value)} /></label>
                    <label className="sm:col-span-2"><span className={labelClass}>Description</span><textarea className={field + " min-h-24 py-2"} maxLength={600} value={values.description} onChange={event => change("description", event.target.value)} /></label>
                    <label><span className={labelClass}>Link name</span><input className={field} readOnly={Boolean(id)} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} placeholder="Generated from the title" value={values.slug} onChange={event => change("slug", event.target.value)} /></label>
                    <label><span className={labelClass}>Visibility</span><select className={field} value={values.visibility} onChange={event => change("visibility", event.target.value)}>
                        {Object.entries(visibility).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select><span className="mt-1.5 block text-xs text-gray-600">{{
                        draft: "Visible in admin only.",
                        link: "Anyone with the link can open this collection.",
                        discoverable: "Available in storefront filters and Page Builder.",
                    }[values.visibility]}</span></label>
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                        {values.coverImage && <img src={getImageUrl(values.coverImage)} alt="Current cover" className="size-16 rounded-lg bg-gray-50 object-contain" />}
                        <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={upload} hidden />
                        <button type="button" disabled={cover.isPending} className={secondary} onClick={() => coverInput.current?.click()}><ImagePlus size={16} aria-hidden="true" />{cover.isPending ? "Uploading…" : values.coverImage ? "Replace cover" : "Upload cover"}</button>
                        {values.coverImage && <button type="button" disabled={cover.isPending} className={secondary} onClick={() => change("coverImage", "")}>Remove cover</button>}
                    </div>
                </section>
                <section aria-label="Selected products" className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="font-semibold text-gray-900">Selected products ({selected.length})</h2>
                        <button type="button" className={secondary} aria-expanded={picker} onClick={() => setPicker(value => !value)}>{picker ? "Close picker" : "Select products"}</button>
                    </div>
                    {picker && <ProductSelector selectedProducts={selected} onChange={setSelected} />}
                    {selected.length ? <ol className="divide-y divide-gray-200 rounded-lg border border-gray-200">
                        {selected.map((product, index) => <li key={product._id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 p-2 sm:flex-nowrap">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                                <img src={getImageUrl(product.image)} alt="" loading="lazy" className="size-10 shrink-0 rounded bg-gray-50 object-contain" />
                                <div className="min-w-0">
                                    <p className="break-words text-sm font-semibold">{index + 1}. {product.name}</p>
                                    {product.isArchived && <span className="text-xs text-gray-600">Unavailable on storefront</span>}
                                </div>
                            </div>
                            <div className="flex shrink-0 items-center">
                                <button type="button" aria-label={"Move " + product.name + " up"} disabled={index === 0} onClick={() => move(index, -1)} className={secondary + " w-11"}><ArrowUp size={15} /></button>
                                <button type="button" aria-label={"Move " + product.name + " down"} disabled={index === selected.length - 1} onClick={() => move(index, 1)} className={secondary + " w-11"}><ArrowDown size={15} /></button>
                                <button type="button" aria-label={"Remove " + product.name} onClick={() => setSelected(items => items.filter(item => item._id !== product._id))} className={secondary + " w-11 text-red-700"}><Trash2 size={15} /></button>
                            </div>
                        </li>)}
                    </ol> : <p className="text-sm text-gray-600">Select the products you want customers to see.</p>}
                </section>
            </fieldset>
            {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {errorText(error)}
                {id && error.response?.status === 409 && <button type="button" className={secondary + " ml-2"} onClick={async () => {
                    const result = await reload();
                    if (result.isSuccess) { load(result.data.collection); setError(null); }
                }}>Reload saved version</button>}
            </div>}
            <button type="submit" className={primary} disabled={save.isPending || cover.isPending}>{save.isPending ? "Saving…" : "Save collection"}</button>
        </form>}
        {notice && <p role="status" className="text-sm text-primary-dark">{notice}</p>}
    </div>;
}
