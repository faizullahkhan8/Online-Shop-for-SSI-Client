import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, FolderSearch, LayoutGrid, Search, X } from "lucide-react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { useGetAllCategories } from "../api/hooks/category.api.js";
import Skeleton from "../Components/UI/Skeleton.jsx";
import {
    buildCategoryDirectory,
    categoryBrowsePath,
    categoryCardPath,
    categoryProductsPath,
    findCategoryTrail,
    searchCategoryDirectory,
} from "../utils/categoryDirectory.js";
import { getSizedImage } from "../utils/imageHelper.js";
import { categoryPath } from "../utils/categoryPath.js";

const categoryGrid = "grid grid-cols-2 items-start gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";
const categoryImageSizes = [
    "(min-width: 1400px) 230px",
    "(min-width: 1280px) calc(20vw - 52px)",
    "(min-width: 1024px) calc(25vw - 54px)",
    "(min-width: 640px) calc(33.333vw - 53px)",
    "calc(50vw - 40px)",
].join(", ");
const cardSurface = "min-w-0 rounded-2xl border border-gray-200 bg-white";

function CategoryImage({ image }) {
    const [failedImage, setFailedImage] = useState(null);
    return (
        <div className="relative grid aspect-square place-items-center overflow-hidden rounded-xl bg-primary-pale">
            {image && image !== failedImage ? (
                <img
                    {...getSizedImage(image, "category", [160, 240, 320, 480], categoryImageSizes)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setFailedImage(image)}
                    className="absolute inset-0 size-full object-contain"
                />
            ) : (
                <LayoutGrid aria-hidden="true" className="size-8 text-primary-dark sm:size-10" strokeWidth={1.6} />
            )}
        </div>
    );
}

function CategoryCard({ category, showParent }) {
    const count = category.children.length;
    const details = [
        showParent && category.parentName,
        count > 0 && `${count} ${count === 1 ? "subcategory" : "subcategories"}`,
    ].filter(Boolean).join(" · ");

    return (
        <li className={cardSurface}>
            <Link
                to={categoryCardPath(category)}
                className="group block rounded-2xl p-2 focus-visible:outline-2 focus-visible:outline-primary-dark sm:p-3"
            >
                <CategoryImage image={category.image} />
                <div className="flex items-center justify-between gap-2 px-1 py-3 sm:px-2">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-gray-900 [overflow-wrap:anywhere] group-hover:text-primary-dark sm:text-base">
                            {category.name}
                        </h3>
                        {details && (
                            <p className="mt-1 text-xs text-gray-600 [overflow-wrap:anywhere]">{details}</p>
                        )}
                    </div>
                    <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-primary-dark" />
                </div>
            </Link>
        </li>
    );
}

function CategorySkeletons() {
    return (
        <div aria-hidden="true" className={categoryGrid}>
            {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className={`${cardSurface} p-2 sm:p-3`}>
                    <Skeleton className="aspect-square w-full rounded-xl" />
                    <Skeleton className="mx-1 my-4 h-4 w-2/3" />
                </div>
            ))}
        </div>
    );
}

function CategoryResults({ categories, loading, isUnavailable, refetch, isBranch }) {
    const [search, setSearch] = useState("");
    const searchInput = useRef(null);
    const results = searchCategoryDirectory(categories, search);
    const searching = Boolean(search.trim());
    const searchLabel = isBranch ? "Search subcategories" : "Search categories";

    const clearSearch = () => {
        setSearch("");
        searchInput.current?.focus();
    };

    return (
        <section aria-labelledby="category-results">
            <div role="search" aria-label="Category search" className="mb-5 flex min-h-12 max-w-xl items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 focus-within:border-primary-dark">
                <Search size={18} aria-hidden="true" className="shrink-0 text-gray-500" />
                <label className="sr-only" htmlFor="category-search">{searchLabel}</label>
                <input
                    id="category-search"
                    ref={searchInput}
                    type="search"
                    maxLength={250}
                    value={search}
                    placeholder={searchLabel}
                    onChange={event => setSearch(event.target.value)}
                    className="min-w-0 flex-1 bg-transparent py-3 text-sm text-gray-900 outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {search && (
                    <button type="button" onClick={clearSearch} aria-label="Clear category search" className="grid size-11 shrink-0 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-primary-dark">
                        <X size={17} aria-hidden="true" />
                    </button>
                )}
            </div>
            <div className="mb-5 border-b border-gray-200 pb-4">
                <h2 id="category-results" className="text-sm font-medium text-gray-700">
                    <span role="status">
                        {loading ? "Loading categories…" : isUnavailable ? "Categories unavailable" : `${results.length} ${results.length === 1 ? "category" : "categories"}`}
                    </span>
                </h2>
            </div>

            {loading ? <CategorySkeletons /> : isUnavailable ? (
                <div role="alert" className="rounded-2xl border border-red-200 bg-white p-7">
                    <h3 className="font-semibold text-gray-900">Categories could not be loaded</h3>
                    <p className="mt-2 text-sm text-gray-600">Check your connection and try again.</p>
                    <button type="button" onClick={() => refetch()} className="mt-5 min-h-11 rounded-lg bg-primary-dark px-4 text-sm font-semibold text-white">Try again</button>
                </div>
            ) : results.length === 0 ? (
                <div className="flex flex-col items-center rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
                    <FolderSearch aria-hidden="true" size={36} className="mb-4 text-primary-dark" />
                    <h3 className="text-lg font-semibold text-gray-900">{searching ? "No matching categories" : "No categories available yet"}</h3>
                    {searching && <button type="button" onClick={clearSearch} className="mt-4 min-h-11 rounded-xl bg-primary-dark px-4 text-sm font-semibold text-white">Clear search</button>}
                </div>
            ) : (
                <ul className={categoryGrid}>
                    {results.map(category => <CategoryCard key={category._id} category={category} showParent={searching} />)}
                </ul>
            )}
        </section>
    );
}

function CategoryBreadcrumbs({ trail }) {
    const categoryLink = "rounded py-1 hover:text-primary-dark focus-visible:outline-2 focus-visible:outline-primary-dark";
    return (
        <nav aria-label="Breadcrumb" className="mb-5 text-xs text-gray-600">
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <li><Link to="/" className={categoryLink}>Home</Link></li>
                <li className="flex items-center gap-2">
                    <span aria-hidden="true">/</span>
                    {trail.length > 0 ? (
                        <Link to={categoryBrowsePath()} className={categoryLink}>All categories</Link>
                    ) : (
                        <span aria-current="page">All categories</span>
                    )}
                </li>
                {trail.map((category, index) => (
                    <li key={category._id} className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true">/</span>
                        {index === trail.length - 1 ? (
                            <span aria-current="page" className="[overflow-wrap:anywhere]">{category.name}</span>
                        ) : (
                            <Link to={categoryBrowsePath(category._id)} className={categoryLink + " [overflow-wrap:anywhere]"}>
                                {category.name}
                            </Link>
                        )}
                    </li>
                ))}
            </ol>
        </nav>
    );
}

export default function CategoryListPage() {
    const { data, loading, error, refetch } = useGetAllCategories();
    const [params] = useSearchParams();
    const { hash } = useLocation();
    const parentId = params.get("parent") || "";
    const heading = useRef(null);
    const previousParent = useRef(parentId);
    const directory = useMemo(() => buildCategoryDirectory(data?.categories || []), [data]);
    const trail = parentId ? findCategoryTrail(directory, parentId) : [];
    const category = trail.at(-1);
    const isUnavailable = error && !data;
    const isMissing = Boolean(parentId && data && !category);

    useEffect(() => {
        if (previousParent.current !== parentId) {
            previousParent.current = parentId;
            heading.current?.focus({ preventScroll: true });
        }
    }, [parentId]);

    if (category?.slug && params.getAll("parent").length === 1) {
        const rest = new URLSearchParams(params);
        rest.delete("parent");
        const query = rest.toString();
        return <Navigate to={categoryPath(category) + (query ? "?" + query : "") + hash} replace />;
    }
    if (category && category.children.length === 0) {
        return <Navigate to={categoryProductsPath(category._id)} replace />;
    }

    return (
        <div className="min-h-screen bg-surface pb-10">
            <div className="site-shell py-6 lg:py-8">
                <CategoryBreadcrumbs trail={trail} />
                <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-gray-200 pb-6">
                    <div className="min-w-0">
                        <h1
                            ref={heading}
                            tabIndex={-1}
                            className="rounded text-3xl font-bold tracking-tight text-gray-900 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-primary-dark lg:text-4xl"
                        >
                            {category?.name || (isMissing ? "Category unavailable" : "All categories")}
                        </h1>
                        {!category && !isMissing && (
                            <p className="mt-2 text-sm text-gray-600">Browse medicines, personal care and everyday essentials by category.</p>
                        )}
                    </div>
                    <Link
                        to={category ? categoryProductsPath(category._id) : isMissing ? categoryBrowsePath() : "/products"}
                        className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-primary-dark [overflow-wrap:anywhere] hover:bg-primary-pale focus-visible:outline-2 focus-visible:outline-primary-dark"
                    >
                        {category ? `Shop all ${category.name}` : isMissing ? "View all categories" : "Browse all products"}
                        <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
                    </Link>
                </header>

                {isMissing ? (
                    <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700">
                        This category may have moved or been removed. Choose a category from All categories.
                    </p>
                ) : (
                    <CategoryResults
                        key={parentId}
                        categories={category?.children || directory}
                        loading={loading}
                        isUnavailable={isUnavailable}
                        refetch={refetch}
                        isBranch={Boolean(category)}
                    />
                )}
            </div>
        </div>
    );
}
