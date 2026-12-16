import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowDown, FileText, LayoutGrid, List } from "lucide-react";
import { usePublicCollection } from "../api/hooks/collection.api";
import ProductCard from "../Components/ProductCard";
import ProductListItem from "../Components/ProductListItem";
import Pagination from "../Components/Pagination";
import { ProductGridSkeleton } from "../Components/UI/Skeleton";
import { getSizedImage } from "../utils/imageHelper";

const sortOptions = [
    { value: "collection", label: "Collection order" },
    { value: "name_asc", label: "Name: A to Z" },
    { value: "price_asc", label: "Price: low to high" },
    { value: "price_desc", label: "Price: high to low" },
];
const productViews = [
    { value: "grid", label: "Grid view", icon: <LayoutGrid size={18} aria-hidden="true" /> },
    { value: "list", label: "List view", icon: <List size={18} aria-hidden="true" /> },
];
const productGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4";
const preserveScroll = { state: { preserveScroll: true } };

function CollectionHero({ collection }) {
    const [coverFailed, setCoverFailed] = useState(false);
    const showCover = Boolean(collection.coverImage) && !coverFailed;

    return (
        <header className={showCover ? "border-b border-gray-200 bg-white text-primary-dark" : "bg-primary-dark text-white"}>
            {showCover && (
                <img
                    {...getSizedImage(collection.coverImage, "banner", [480, 768, 1280, 1920], "100vw")}
                    alt=""
                    width="1500"
                    height="500"
                    fetchPriority="high"
                    decoding="async"
                    onError={() => setCoverFailed(true)}
                    className="block aspect-[3/1] h-auto w-full bg-primary-pale object-contain"
                />
            )}
            <div className={`site-shell grid items-center gap-5 py-6 sm:py-8 ${collection.curator ? "lg:grid-cols-[minmax(0,1fr)_minmax(18rem,23rem)]" : ""}`}>
                <div className="min-w-0">
                    <h1 className="max-w-3xl break-words text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">{collection.title}</h1>
                    {collection.curator && <p className={`mt-2 break-words text-sm font-semibold ${showCover ? "text-primary-dark" : "text-primary-pale"}`}>{collection.curator}</p>}
                    {collection.description && <p className={`mt-3 max-w-2xl whitespace-pre-line break-words text-sm leading-6 sm:text-base ${showCover ? "text-gray-700" : "text-primary-pale"}`}>{collection.description}</p>}
                    <a href="#collection-products" className={`mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold ${showCover ? "bg-primary-dark text-white hover:bg-primary" : "bg-white text-primary-dark hover:bg-primary-pale"}`}>
                        Browse collection <ArrowDown size={16} aria-hidden="true" />
                    </a>
                </div>
                {collection.curator && (
                    <aside aria-label="Prescription help" className="rounded-xl bg-primary-pale p-4 text-primary-dark sm:p-5">
                        <div className="flex items-center gap-2.5">
                            <FileText size={19} aria-hidden="true" />
                            <h2 className="text-lg font-bold">Have a prescription?</h2>
                        </div>
                        <p className="mt-2 text-sm">Upload it for pharmacist review.</p>
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                            <Link to="/upload-prescription" className="inline-flex min-h-11 items-center rounded-lg bg-primary-dark px-3 text-sm font-semibold text-white hover:bg-primary">Upload prescription</Link>
                            <Link to="/contact-us" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Contact pharmacy</Link>
                        </div>
                    </aside>
                )}
            </div>
        </header>
    );
}

function CollectionSelect({ label, value, options, onChange }) {
    const id = useId();
    return (
        <div className="min-w-0">
            <label htmlFor={id} className="mb-1 block text-xs font-semibold text-gray-700">{label}</label>
            <select id={id} value={value} onChange={event => onChange(event.target.value)}
                className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:border-primary-dark">
                {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
        </div>
    );
}

function CollectionToolbar({ filters, change, categories, view, active, clear }) {
    const categoryOptions = [{ value: "", label: "All categories in this collection" }, ...categories];
    if (filters.category && !categoryOptions.some(option => option.value === filters.category)) {
        categoryOptions.push({ value: filters.category, label: "Selected category" });
    }

    return (
        <div className="mb-5 grid items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-[repeat(2,minmax(0,1fr))_auto]">
            <CollectionSelect label="Category" value={filters.category} options={categoryOptions} onChange={value => change("category", value)} />
            <CollectionSelect label="Sort by" value={filters.sort} options={sortOptions} onChange={value => change("sort", value === "collection" ? "" : value)} />
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2 sm:justify-end lg:col-span-1">
                <div role="group" aria-label="Product view" className="flex w-fit shrink-0 gap-1 rounded-lg border border-gray-200 p-1">
                    {productViews.map(({ value, label, icon }) => (
                        <button key={value} type="button" aria-label={label} aria-pressed={view === value}
                            onClick={() => change("view", value === "grid" ? "" : value, false)}
                            className={`grid size-11 place-items-center rounded-md ${view === value ? "bg-primary-dark text-white" : "text-gray-700 hover:bg-primary-pale"}`}>
                            {icon}
                        </button>
                    ))}
                </div>
                {active && <button type="button" onClick={clear} className="min-h-11 px-2 text-sm font-semibold text-primary-dark underline underline-offset-4">Clear filters</button>}
            </div>
        </div>
    );
}

export default function CollectionPage() {
    const { slug } = useParams();
    const [params, setParams] = useSearchParams();
    const results = useRef(null);

    const requested = Number(params.get("page") || 1);
    const page = Number.isSafeInteger(requested) && requested > 0 && requested < Number.MAX_SAFE_INTEGER / 12 ? requested : 1;
    const category = /^[a-f0-9]{24}$/i.test(params.get("category") || "") ? params.get("category").toLowerCase() : "";
    const sort = sortOptions.some(option => option.value === params.get("sort")) ? params.get("sort") : "collection";
    const view = params.get("view") === "list" ? "list" : "grid";
    const active = Boolean(category || sort !== "collection");
    const filters = { category, sort };
    const query = usePublicCollection(slug, {
        page, category: category || undefined,
        sort: sort === "collection" ? undefined : sort,
    });
    const collection = query.data?.collection;
    const title = collection?.title;
    const visibility = collection?.visibility;
    const missing = query.error?.response?.status === 404;
    const maximum = Math.max(1, query.data?.totalPages || 1);
    const updating = query.isPlaceholderData;

    const updateParams = useCallback((edit, navigation = preserveScroll) => {
        // Browser history reflects rapid filter changes before React finishes rendering the new location.
        const next = new URLSearchParams(window.location.search);
        const previous = next.toString();
        edit(next);
        next.delete("rx");
        if (next.toString() !== previous) setParams(next, navigation);
    }, [setParams]);
    const change = useCallback((key, value, resetPage = true) => {
        updateParams(next => {
            if (value) next.set(key, value);
            else next.delete(key);
            if (resetPage) next.delete("page");
        });
    }, [updateParams]);
    const clear = () => updateParams(next => {
        for (const key of ["category", "sort", "page"]) next.delete(key);
    });

    useEffect(() => {
        if (!title && !missing) return;
        const oldTitle = document.title;
        document.title = title ? title + " | Zada Pharmacy" : "Collection unavailable | Zada Pharmacy";
        const meta = document.createElement("meta");
        if (missing || visibility === "link") {
            meta.name = "robots";
            meta.content = "noindex";
            document.head.append(meta);
        }
        return () => { document.title = oldTitle; meta.remove(); };
    }, [title, visibility, missing]);

    useEffect(() => {
        if (!query.data || updating || page <= maximum) return;
        updateParams(next => {
            if (next.toString() !== params.toString()) return;
            if (maximum === 1) next.delete("page");
            else next.set("page", String(maximum));
        }, { ...preserveScroll, replace: true });
    }, [query.data, updating, page, maximum, params, updateParams]);

    return <div className="min-h-screen">
        {collection && !query.isError && <CollectionHero key={collection.slug + ":" + collection.coverImage} collection={collection} />}
        <div className="site-shell py-7 sm:py-10">
            <Link to="/products" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark hover:underline">Browse all products</Link>
            {query.isPending ? <div className="pt-6" aria-label="Loading collection"><ProductGridSkeleton count={8} /></div>
                : query.isError ? <div className="rounded-2xl border border-gray-200 bg-white p-6">
                    <h1 className="text-2xl font-bold">{missing ? "Collection unavailable" : "Could not load collection"}</h1>
                    {!missing && <button type="button" className="mt-4 min-h-11 rounded-lg bg-primary-dark px-4 text-white" onClick={() => query.refetch()}>Retry</button>}
                </div> : <section ref={results} id="collection-products" tabIndex={-1} aria-labelledby="collection-products-heading" className="scroll-mt-48">
                    <h2 id="collection-products-heading" className="mb-4 mt-2 text-2xl font-bold text-gray-900">Products in this collection</h2>
                    <CollectionToolbar filters={filters} change={change}
                        categories={query.data.categories || []} view={view} active={active} clear={clear} />
                    <p role="status" className="mb-4 text-sm text-gray-600">
                        {updating ? "Updating products…" : `${query.data.totalProducts} ${query.data.totalProducts === 1 ? "product" : "products"}`}
                    </p>
                    <div aria-busy={updating}>
                        {updating ? <div aria-hidden="true"><ProductGridSkeleton count={4} className={productGrid} /></div>
                            : query.data.products.length ? <div className={view === "grid" ? productGrid : "space-y-4"}>
                                {query.data.products.map(product => view === "grid" ? <ProductCard key={product._id} product={product} /> : <ProductListItem key={product._id} product={product} />)}
                            </div> : <div className="rounded-xl border border-dashed border-gray-300 bg-white p-6">
                                <p className="text-gray-700">{active ? "No products match these filters." : "This collection currently has no available listings."}</p>
                                {active && <button type="button" onClick={clear} className="mt-2 min-h-11 text-sm font-semibold text-primary-dark underline underline-offset-4">Clear filters</button>}
                            </div>}
                    </div>
                    {!updating && <Pagination currentPage={page} totalPages={query.data.totalPages} onPageChange={next => {
                        change("page", next === 1 ? "" : String(next), false);
                        results.current?.focus({ preventScroll: true });
                        results.current?.scrollIntoView({ block: "start" });
                    }} />}
                </section>}
        </div>
    </div>;
}
