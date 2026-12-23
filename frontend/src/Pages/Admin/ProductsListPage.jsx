import { usePendingActions } from "../../hooks/usePendingActions";
import StockAdjustmentModal from "../../Components/Admin/StockAdjustmentModal";
import { toast } from "react-toastify";
import Skeleton from "../../Components/UI/Skeleton";
import { QueryError } from "../../UI/QueryState";
import {
    useAdminProducts,
    useDeleteProduct,
    useRestoreProduct,
} from "../../api/hooks/product.api.js";
import { useCollections } from "../../api/hooks/collection.api";
import { useGetAllCategories } from "../../api/hooks/category.api.js";
import { useCallback, useEffect, useState, useRef } from "react";
import { useDebouncedSearch, useSlowSearch } from "../../hooks/useCatalogSearch";
import { ChevronLeft, ChevronRight, Edit, PackageOpen, Trash, PackagePlus, Search, X } from "lucide-react";
import { useSelector } from "react-redux";
import { Link, useSearchParams } from "react-router-dom";
import DeleteDialog from "../../UI/DialogBox.jsx";
import Pagination from "../../Components/Pagination.jsx";
import { categoryOptions } from "../../utils/catalogFilters.js";
import { getImageUrl, handleImageError } from "../../utils/imageHelper.js";

const PAGE_SIZE = 10;
const STOCK_OPTIONS = [["", "Any stock level"], ["in_stock", "In stock"], ["low_stock", "Low stock"], ["out_of_stock", "Out of stock"]];
const IMAGE_OPTIONS = [["", "Any photo status"], ["with_image", "Has photo"], ["without_image", "Missing photo"]];
const CATALOG_OPTIONS = [["", "Active products"], ["1", "Archived products"]];
const controlClass = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 disabled:bg-gray-50 disabled:text-gray-500";

function FilterSelect({ label, value, options, onChange, disabled }) {
    return (
        <label className="grid min-w-0 gap-1.5 text-sm font-medium text-gray-700">
            {label}
            <select className={controlClass} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
                {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
        </label>
    );
}

function formatPrice({ min, max } = {}) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return "\u2014";
    const minimum = min.toLocaleString();
    return max === min ? "Rs " + minimum : "Rs " + minimum + " – Rs " + max.toLocaleString();
}

const ProductList = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const isAdmin = useSelector(state => state.auth.user?.role === "admin");
    const archived = isAdmin && searchParams.get("archived") === "1";
    const prescriptionReview = isAdmin && !archived && searchParams.get("prescriptionReview") === "1";
    const search = (searchParams.get("search") || "").slice(0, 250).trim();
    const categoryParam = searchParams.get("category") || "";
    const category = /^[a-f0-9]{24}$/i.test(categoryParam) ? categoryParam.toLowerCase() : "";
    const collectionParam = searchParams.get("collection") || "";
    const collection = /^[a-f0-9]{24}$/i.test(collectionParam) ? collectionParam.toLowerCase() : "";
    const collectionList = useCollections(true);
    const stock = STOCK_OPTIONS.some(([key]) => key === searchParams.get("stock")) ? searchParams.get("stock") : "";
    const image = IMAGE_OPTIONS.some(([key]) => key === searchParams.get("image")) ? searchParams.get("image") : "";
    const [searchInput, setSearchInput] = useState({ applied: search, value: search });
    const [composing, setComposing] = useState(false);
    const searchField = useRef(null);
    if (searchInput.applied !== search) setSearchInput({ applied: search, value: search });
    const searchText = searchInput.applied === search ? searchInput.value : search;
    const [stockProductId, setStockProductId] = useState(null);
    const { restoreProduct } = useRestoreProduct();
    const requestedPage = Number(searchParams.get("page") || 1);
    const page = requestedPage > 0 && Number.isSafeInteger(requestedPage) && Number.isSafeInteger((requestedPage - 1) * PAGE_SIZE) ? requestedPage : 1;
    const { pending, run, isLocked } = usePendingActions();

    const {
        data: productsData,
        isPending: getAllProductsLoading,
        isFetching: refreshing,
        isPlaceholderData,
        error: getAllProductsError,
        refetch: reloadProducts,
    } = useAdminProducts({
        page, limit: PAGE_SIZE, search, category, stock, image, collection,
        archived: archived ? "1" : "0", prescriptionReview: prescriptionReview ? "1" : "0",
        summary: "true",
    });
    const slowSearch = useSlowSearch(refreshing);
    const displayedPage = productsData?.currentPage || page;
    const { data: categoriesData, loading: categoriesLoading, error: categoriesError } = useGetAllCategories();
    const products = productsData?.products || [];
    const totalProducts = productsData?.totalProducts ?? 0;
    const totalPages = productsData?.totalPages || 1;
    const categoryChoices = categoryOptions((categoriesData?.categories || []).map(item => ({
        value: item._id,
        label: item.name,
        parentId: item.parentId?._id || item.parentId,
    }))).map(item => [item.value, `${"\u00a0\u00a0".repeat(item.depth)}${item.label}`]);
    const categoryUnavailable = category && !categoryChoices.some(([key]) => key === category);
    const collectionChoices = (collectionList.data?.collections || []).map(item => [item._id, item.title]);
    const hasFilters = Boolean(search || collection || category || stock || image || archived || prescriptionReview);

    useEffect(() => {
        if (!productsData || refreshing || isPlaceholderData || getAllProductsError || page <= totalPages) return;
        setSearchParams(previous => {
            const next = new URLSearchParams(previous);
            if (totalPages === 1) next.delete("page");
            else next.set("page", totalPages);
            return next;
        }, { replace: true });
    }, [getAllProductsError, isPlaceholderData, page, productsData, refreshing, setSearchParams, totalPages]);

    const setFilter = (key, value) => setSearchParams(previous => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        next.delete("page");
        return next;
    });

    const applySearch = useCallback(term => {
        setSearchParams(previous => {
            const next = new URLSearchParams(previous);
            if (term) next.set("search", term);
            else next.delete("search");
            next.delete("page");
            return next;
        }, { replace: true, state: { preserveScroll: true } });
    }, [setSearchParams]);
    useDebouncedSearch(searchText, search, applySearch, !composing);

    const changeSearch = value => {
        setSearchInput({ applied: search, value });
        if (!value && search && !composing) applySearch("");
    };

    const clearFilters = () => {
        setSearchInput({ applied: "", value: "" });
        setSearchParams(previous => {
            const next = new URLSearchParams(previous);
            ["search", "category", "collection", "stock", "image", "archived", "prescriptionReview", "page"].forEach(key => next.delete(key));
            return next;
        });
    };

    const handlePageChange = (newPage) => {
        setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (newPage === 1) next.delete("page");
            else next.set("page", newPage);
            return next;
        });
    };

    const { deleteProduct } = useDeleteProduct();

    const [productState, setProductState] = useState({
        type: "",
        data: null,
    });

    const handleDelete = () => run("product", "archive", async () => {
        if (!productState.data?._id) return;
        const response = await deleteProduct(productState.data._id);
        if (response?.success) {
            setProductState({ type: "", data: null });
        }
    });

    const handleRestore = () => run("product", "restore", async () => {
        if (productState.type !== "restore" || !productState.data?._id) return;
        try {
            const result = await restoreProduct(productState.data._id);
            if (result?.success) setProductState({ type: "", data: null });
        } catch { /* The API hook reports the error; retain the confirmation for retry. */ }
    });
    const isRestore = productState.type === "restore";

    return (
        <div className="space-y-6">
            <StockAdjustmentModal productId={stockProductId} onClose={() => setStockProductId(null)} onAdjusted={() => { setStockProductId(null); toast.success("Stock adjustment recorded."); }} />
            <DeleteDialog
                isOpen={productState.type === "delete" || isRestore}
                onClose={() => { if (!isLocked("product")) setProductState({ type: "", data: null }); }}
                onConfirm={isRestore ? handleRestore : handleDelete}
                title={isRestore ? "Restore Product" : "Archive Product"}
                confirmLabel={isRestore ? "Restore product" : "Archive product"}
                tone={isRestore ? "positive" : "danger"}
                message={isRestore ? `Restore "${productState.data?.name || "this product"}" to the store? Its stock and order history will be preserved.` : "Archive this product from the store? Existing orders and stock history will be preserved."}
                loading={Boolean(pending.product)}
                pendingLabel={isRestore ? "Restoring…" : "Archiving…"}
            />

            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-display text-gray-900">
                        Products
                    </h2>
                    <p className="mt-1 text-sm text-gray-600">Manage your product inventory.</p>
                </div>
            </header>

            <section aria-label="Product search and filters" className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
                <form role="search" aria-label="Search admin products" className="grid gap-1.5" onSubmit={event => {
                    event.preventDefault();
                    const term = searchText.trim();
                    if (!composing && term !== search) applySearch(term);
                }}>
                    <label htmlFor="admin-product-search" className="text-sm font-medium text-gray-700">Search products</label>
                    <div className="flex gap-2">
                        <div className="relative min-w-0 flex-1">
                            <Search size={18} aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto text-gray-500" />
                            <input ref={searchField} id="admin-product-search" type="search" value={searchText} maxLength={250}
                                placeholder="Name, brand or SKU" className={`${controlClass} pl-9 pr-12 placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden`}
                                onChange={event => changeSearch(event.target.value)}
                                onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
                            {searchText && <button type="button" aria-label="Clear search"
                                onClick={() => { changeSearch(""); searchField.current?.focus(); }}
                                className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-primary-dark">
                                <X size={16} aria-hidden="true" />
                            </button>}
                        </div>
                        <button type="submit" className="min-h-11 shrink-0 rounded-lg bg-primary-dark px-4 text-sm font-semibold text-white hover:bg-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark">Search</button>
                    </div>
                </form>
                <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <FilterSelect label="Category" value={category} onChange={value => setFilter("category", value)} disabled={categoriesLoading || Boolean(categoriesError)}
                        options={[["", categoriesLoading ? "Loading categories…" : categoriesError ? "Categories unavailable" : "All categories"], ...(categoryUnavailable ? [[category, "Selected category"]] : []), ...categoryChoices]} />
                    <FilterSelect label="Collection" value={collection} onChange={value => setFilter("collection", value)} disabled={collectionList.isPending || collectionList.isError}
                        options={[["", collectionList.isPending ? "Loading collections…" : collectionList.isError ? "Collections unavailable" : "All collections"],
                            ...(collection && !collectionChoices.some(([key]) => key === collection) ? [[collection, "Selected collection"]] : []), ...collectionChoices]} />
                    <FilterSelect label="Stock" value={stock} options={STOCK_OPTIONS} onChange={value => setFilter("stock", value)} />
                    <FilterSelect label="Photo" value={image} options={IMAGE_OPTIONS} onChange={value => setFilter("image", value)} />
                    <FilterSelect label="Catalog status" value={archived ? "1" : ""} options={CATALOG_OPTIONS} onChange={value => setFilter("archived", value)} />
                </div>
                {!archived && (
                    <label className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-gray-700">
                        <input type="checkbox" checked={prescriptionReview}
                            onChange={event => setFilter("prescriptionReview", event.target.checked ? "1" : "")} />
                        Needs prescription classification
                    </label>
                )}
                <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-2">
                    <p role="status" className="text-sm font-medium text-gray-600">
                        {getAllProductsLoading ? "Loading products…" : getAllProductsError ? "Products unavailable" : `${totalProducts.toLocaleString()} ${totalProducts === 1 ? "product" : "products"}${slowSearch ? " · Updating…" : ""}`}
                    </p>
                    <button type="button" onClick={clearFilters} disabled={!hasFilters && !searchText}
                        className="min-h-11 rounded-lg px-3 text-sm font-semibold text-primary-dark hover:bg-primary-pale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent">Clear filters</button>
                </div>
            </section>
            {/* Table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm transition-colors duration-200 overflow-hidden">
                <div role="region" aria-label="Products table" aria-busy={refreshing} tabIndex={0} className="overflow-x-auto">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr className="bg-gray-50/50">
                                <th className="px-6 py-4 text-left text-xs font-black uppercase tracking-widest text-gray-400 border-b border-gray-100">
                                    Product
                                </th>
                                <th className="px-6 py-4 text-left text-xs font-black uppercase tracking-widest text-gray-400 border-b border-gray-100">
                                    Category
                                </th>
                                <th className="px-6 py-4 text-left text-xs font-black uppercase tracking-widest text-gray-400 border-b border-gray-100">
                                    Price
                                </th>
                                <th className="px-6 py-4 text-left text-xs font-black uppercase tracking-widest text-gray-400 border-b border-gray-100">
                                    Stock
                                </th>
                                <th className="px-6 py-4 text-right text-xs font-black uppercase tracking-widest text-gray-400 border-b border-gray-100">
                                    Actions
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {getAllProductsLoading ? (
                                Array.from({ length: 5 }, (_, index) => (
                                    <tr key={index} aria-hidden="true">
                                        {["w-44", "w-20", "w-16", "w-10", "ml-auto w-28"].map(width => (
                                            <td key={width} className="px-6 py-5"><Skeleton className={`h-7 ${width}`} /></td>
                                        ))}
                                    </tr>
                                ))
                            ) : getAllProductsError ? (
                                <tr>
                                    <td colSpan={5} className="px-4">
                                        <QueryError message="Products could not be loaded. Your search and filters are saved." onRetry={() => reloadProducts()} />
                                    </td>
                                </tr>
                            ) : products.length > 0 ? (
                                products.map((product) => (
                                    <tr
                                        key={product._id}
                                        className="group hover:bg-gray-50 transition-colors"
                                    >
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                                                    <img
                                                        src={getImageUrl(product.image, "product")}
                                                        onError={event => handleImageError(event, "product")}
                                                        className="w-full h-full object-cover"
                                                        loading="lazy"
                                                        alt=""
                                                    />
                                                </div>
                                                <div className="min-w-36 max-w-56">
                                                    <span className="line-clamp-2 text-sm font-medium text-gray-900">{product.name}</span>
                                                    {product.sku && <span className="mt-0.5 block text-xs text-gray-600">{product.sku}</span>}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2.5 py-1 rounded-md">
                                                {product.category
                                                    ? product.category.name
                                                    : "Uncategorized"}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="text-sm font-semibold text-gray-900">
                                                {formatPrice(product.priceRange)}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-2">
                                                <div aria-hidden="true"
                                                    className={`h-2 w-2 shrink-0 rounded-full ${product.stock <= 0 || product.stock == null ? "bg-red-500" : product.stock <= (product.lowStock >= 0 && typeof product.lowStock === "number" ? product.lowStock : 5) ? "bg-amber-500" : "bg-green-500"}`}
                                                />
                                                <span className="text-sm font-medium text-gray-700">
                                                    {product.stock ?? 0}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-right flex gap-2 justify-end">
                                            {isAdmin && <Link
                                                to={`/admin-dashboard/products/${product._id}/edit`}
                                                aria-label={`Edit ${product.name}`}
                                                className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                            >
                                                <Edit
                                                    size={16}
                                                    className="text-primary hover:text-primary-dark transition-colors"
                                                />
                                            </Link>}
                                            {!archived && <button type="button" onClick={() => setStockProductId(product._id)} aria-label={`Adjust stock for ${product.name}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-primary-dark hover:bg-primary-pale"><PackagePlus size={17} aria-hidden="true" />Adjust stock</button>}
                                            {archived && <button disabled={Boolean(pending.product)} onClick={() => setProductState({ type: "restore", data: product })} className="rounded-lg border px-3 py-2 text-sm">Restore</button>}
                                            {isAdmin && <button disabled={archived} aria-label="Archive product"
                                                onClick={() => {
                                                    setProductState({
                                                        type: "delete",
                                                        data: product,
                                                    });
                                                }}
                                                className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 transition-colors"
                                            >
                                                <Trash size={16} />
                                            </button>}
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="py-24 text-center"
                                    >
                                        <div className="flex flex-col items-center gap-3">
                                            <PackageOpen
                                                size={48}
                                                className="text-gray-300"
                                                strokeWidth={1.5}
                                            />
                                            <div className="space-y-1">
                                                <p className="text-sm font-semibold text-gray-900">
                                                    {hasFilters ? "No products match your search or filters" : "No products yet"}
                                                </p>
                                                <p className="text-sm text-gray-500">
                                                    {hasFilters ? "Try a different search or clear your filters." : "Add your first product to get started."}
                                                </p>
                                            </div>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Pagination */}
            {totalPages > 1 && !getAllProductsError && (
                <>
                    <div className="hidden justify-center sm:flex">
                        <Pagination currentPage={displayedPage} totalPages={totalPages} onPageChange={handlePageChange} disabled={isPlaceholderData} />
                    </div>
                    <nav aria-label="Product pages" className="flex min-h-11 items-center justify-between gap-2 sm:hidden">
                        <button type="button" aria-label="Previous page" disabled={isPlaceholderData || displayedPage <= 1} onClick={() => handlePageChange(displayedPage - 1)} className="grid size-11 place-items-center rounded-lg border border-gray-200 text-primary-dark disabled:opacity-40"><ChevronLeft size={18} aria-hidden="true" /></button>
                        <span className="text-sm text-gray-700">Page {Math.min(displayedPage, totalPages)} of {totalPages}</span>
                        <button type="button" aria-label="Next page" disabled={isPlaceholderData || displayedPage >= totalPages} onClick={() => handlePageChange(displayedPage + 1)} className="grid size-11 place-items-center rounded-lg border border-gray-200 text-primary-dark disabled:opacity-40"><ChevronRight size={18} aria-hidden="true" /></button>
                    </nav>
                </>
            )}
        </div>
    );
};

export default ProductList;
