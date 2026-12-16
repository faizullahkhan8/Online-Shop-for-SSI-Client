import { categoryPath } from "../utils/categoryPath";
import { productPath } from "../utils/productPath";
import { createPortal } from "react-dom";
import { useDialog } from "../hooks/useDialog";
import { useState, useRef, useMemo } from "react";
import { useDebouncedSearch, useSlowSearch } from "../hooks/useCatalogSearch";
import { useNavigate } from "react-router-dom";
import {
    Search,
    X,
    TrendingUp,
    ArrowUpRight,
    Package,
    Layers,
    ChevronRight,
} from "lucide-react";
import { useCatalogProducts } from "../api/hooks/product.api";
import { useGetAllCategories } from "../api/hooks/category.api";
import { getImageUrl, handleImageError } from "../utils/imageHelper";

const RECENT_SEARCHES_KEY = "zada_recent_searches";

function OpenSearchModal({ onClose }) {
    const navigate = useNavigate();
    const inputRef = useRef(null);
    const modalRef = useRef(null);
    useDialog(true, onClose, modalRef);

    const [searchTerm, setSearchTerm] = useState("");
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const [recentSearches, setRecentSearches] = useState(() => {
        try {
            const stored = JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) || "[]");
            return Array.isArray(stored) ? stored.filter(term => typeof term === "string" && term.length <= 250).slice(0, 6) : [];
        } catch {
            return [];
        }
    });
    const [composing, setComposing] = useState(false);
    useDebouncedSearch(searchTerm, debouncedQuery, setDebouncedQuery, !composing);
    const { data, refreshing, loading, isPlaceholderData, error, refetch } = useCatalogProducts({
        search: debouncedQuery,
        limit: 8,
        suggestions: "true",
        sort: debouncedQuery ? "relevance" : "bestselling",
    });
    const slowSearch = useSlowSearch(refreshing);
    const products = data?.products;
    const { data: categoriesData } = useGetAllCategories();
    const allCategories = categoriesData?.categories;
    const changeSearch = text => {
        const value = text.slice(0, 250);
        setSearchTerm(value);
        if (!value && !composing) setDebouncedQuery("");
    };

    // Save recent search
    const addRecentSearch = (term) => {
        if (!term || !term.trim()) return;
        const clean = term.trim();
        const updated = [clean, ...recentSearches.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
        setRecentSearches(updated);
        try {
            localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
        } catch (err) {
            console.error("Failed to save recent search:", err);
        }
    };

    // Remove single recent search
    const removeRecentSearch = (e, termToRemove) => {
        e.stopPropagation();
        const updated = recentSearches.filter((s) => s !== termToRemove);
        setRecentSearches(updated);
        try {
            localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
        } catch (err) {
            console.error("Failed to update recent searches:", err);
        }
    };

    // Clear all recent searches
    const clearAllRecent = () => {
        setRecentSearches([]);
        try {
            localStorage.removeItem(RECENT_SEARCHES_KEY);
        } catch (err) {
            console.error("Failed to clear recent searches:", err);
        }
    };

    // 5. Generate matching search phrase suggestions based on search query and products
    const matchingSuggestions = useMemo(() => {
        if (!debouncedQuery) return [];
        const suggestions = new Set();

        // Add direct product title variations
        (products || []).forEach((p) => {
            if (p.name) {
                suggestions.add(p.name);
            }
        });

        // Add matching category names
        (allCategories || []).forEach((cat) => {
            if (cat.name?.toLowerCase().includes(debouncedQuery.toLowerCase())) {
                suggestions.add(cat.name);
            }
        });

        return Array.from(suggestions).slice(0, 8);
    }, [debouncedQuery, products, allCategories]);

    // 6. Matching Categories based on search query
    const matchingCategories = useMemo(() => {
        if (!debouncedQuery) {
            return (allCategories || []).slice(0, 6);
        }
        return (allCategories || [])
            .filter((c) => c.name?.toLowerCase().includes(debouncedQuery.toLowerCase()))
            .slice(0, 6);
    }, [debouncedQuery, allCategories]);

    // Navigation handlers
    const handleProductClick = (product) => {
        if (searchTerm.trim()) {
            addRecentSearch(searchTerm.trim());
        }
        onClose();
        navigate(productPath(product));
    };

    const handleCategoryClick = (category) => {
        if (searchTerm.trim()) {
            addRecentSearch(searchTerm.trim());
        }
        onClose();
        navigate(categoryPath(category));
    };

    const handleSuggestionClick = (queryText) => {
        changeSearch(queryText);
        addRecentSearch(queryText);
    };

    const handleSubmitSearch = (e) => {
        e?.preventDefault();
        if (composing || !searchTerm.trim()) return;
        addRecentSearch(searchTerm.trim());
        onClose();
        navigate(`/products?search=${encodeURIComponent(searchTerm.trim())}`);
    };

    const displayProducts = products || [];

    return createPortal(
        <div className="fixed inset-0 z-[1000] flex items-start justify-center p-3 sm:p-4 md:pt-14 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
            {/* Backdrop click dismiss */}
            <div data-dialog-backdrop="" aria-hidden="true" className="fixed inset-0" onClick={onClose} />

            {/* Modal Card */}
            <div
                ref={modalRef}
                role="dialog" aria-modal="true" aria-label="Search products" tabIndex={-1}
                className="relative w-full max-w-[840px] bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden z-10 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200"
            >
                {/* -- 1. Top Search Header Input -- */}
                <div className="p-3.5 sm:p-4 border-b border-gray-100 bg-white sticky top-0 z-20">
                    <form onSubmit={handleSubmitSearch} className="relative flex items-center">
                        <Search
                            size={19}
                            className="absolute left-3.5 text-gray-400 pointer-events-none"
                        />
                        <input
                            aria-label="Search products"
                            ref={inputRef}
                            type="search"
                            maxLength={250}
                            value={searchTerm}
                            onChange={event => changeSearch(event.target.value)}
                            onCompositionStart={() => setComposing(true)}
                            onCompositionEnd={() => setComposing(false)}
                            placeholder="Search for Medicines & more..."
                            className="w-full h-11 pl-11 pr-28 text-sm font-medium text-gray-900 bg-gray-50/80 hover:bg-gray-50 focus:bg-white rounded-xl border border-gray-200 focus:border-primary focus:ring-4 focus:ring-primary/10 outline-none transition-all placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden"
                        />
                        <div className="absolute right-3 flex items-center gap-0.5">
                            {searchTerm ? (
                                <button
                                    type="button"
                                    onClick={() => { changeSearch(""); inputRef.current?.focus(); }}
                                    className="grid size-11 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-primary-dark"
                                    aria-label="Clear search"
                                >
                                    <X size={14} />
                                </button>
                            ) : null}
                            <button
                                type="button"
                                onClick={onClose}
                                className="grid size-11 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-primary-dark"
                                aria-label="Close search"
                            >
                                <X size={18} />
                            </button>
                        </div>
                    </form>
                </div>

                {/* -- 2. Scrollable Body Content -- */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-5 divide-y divide-gray-100/80">

                    {/* Section 1: Recent Searches (if available) */}
                    {recentSearches.length > 0 && (
                        <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                                    Recent Searches
                                </h4>
                                <button
                                    onClick={clearAllRecent}
                                    className="text-xs font-semibold text-gray-400 hover:text-red-500 transition-colors cursor-pointer"
                                >
                                    Clear all
                                </button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {recentSearches.map((term, idx) => (
                                    <div
                                        key={idx}
                                        className="group inline-flex min-w-0 max-w-full items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-100/80 hover:bg-primary-pale text-xs font-semibold text-gray-700 hover:text-primary transition-colors cursor-pointer border border-transparent hover:border-primary-light"
                                    >
                                        <button type="button" onClick={() => handleSuggestionClick(term)} className="min-w-0 truncate text-left">
                                            {term}
                                        </button>
                                        <button aria-label="Remove item"
                                            type="button"
                                            onClick={(e) => removeRecentSearch(e, term)}
                                            className="p-0.5 rounded-full text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors ml-0.5"
                                        >
                                            <X size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Section 2: Trending Searches OR Matching Search Suggestions */}
                    <div className="space-y-2.5 pt-4 first:pt-0">
                        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                            {debouncedQuery ? (
                                <>Matching Searches</>
                            ) : (
                                <>
                                    <TrendingUp size={13} className="text-primary" />
                                    Trending Searches
                                </>
                            )}
                        </h4>
                        <div className="flex flex-wrap gap-2">
                            {(debouncedQuery ? (isPlaceholderData ? [] : matchingSuggestions) : displayProducts.map(product => product.name).filter(Boolean)).map(
                                (item, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => handleSuggestionClick(item)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-primary-pale text-xs font-medium text-gray-700 hover:text-primary border border-gray-200 hover:border-primary/40 transition-all cursor-pointer shadow-2xs group"
                                    >
                                        <ArrowUpRight
                                            size={12}
                                            className="text-gray-400 group-hover:text-primary transition-colors"
                                        />
                                        <span className="truncate max-w-[220px]">{item}</span>
                                    </button>
                                )
                            )}
                        </div>
                    </div>

                    {/* Section 3: Matching Products OR Trending Products */}
                    <div className="space-y-3 pt-4">
                        <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                                <Package size={13} className="text-primary" />
                                {isPlaceholderData ? "Products" : debouncedQuery ? "Matching Products" : "Trending Products"}
                            </h4>
                            {debouncedQuery && !isPlaceholderData && displayProducts.length > 0 && (
                                <button
                                    onClick={handleSubmitSearch}
                                    className="text-xs font-bold text-primary hover:text-primary-dark flex items-center gap-0.5 cursor-pointer"
                                >
                                    View all ({data.totalProducts}) <ChevronRight size={13} />
                                </button>
                            )}
                        </div>

                        {slowSearch && <p role="status" className="text-xs text-gray-600">Updating…</p>}
                        {error ? (
                            <div role="alert" className="rounded-xl border border-gray-200 p-4 text-sm text-gray-700">
                                Search could not load. <button type="button" onClick={() => refetch()} className="font-semibold text-primary-dark underline">Try again</button>
                            </div>
                        ) : displayProducts.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                                {displayProducts.slice(0, 8).map((product) => {
                                    const lowestPrice = product.effectivePrice;
                                    const highestPrice = product.effectiveMaxPrice;
                                    const hasDiscount = lowestPrice < product.regularPrice;
                                    return (
                                        <button
                                            key={product._id}
                                            type="button"
                                            onClick={() => handleProductClick(product)}
                                            className="flex items-center gap-3 p-2.5 rounded-xl border border-gray-200/90 hover:border-primary/60 bg-white hover:bg-primary-pale/20 transition-all text-left cursor-pointer group shadow-2xs hover:shadow-xs focus-visible:outline-2 focus-visible:outline-primary-dark"
                                        >
                                            {/* Product Image */}
                                            <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center p-1 shrink-0 overflow-hidden group-hover:scale-105 transition-transform">
                                                <img
                                                    src={getImageUrl(product.image, "product")}
                                                    alt="" loading="lazy"
                                                    onError={(e) => handleImageError(e, "product")}
                                                    className="w-full h-full object-contain"
                                                />
                                            </div>

                                            {/* Product Info */}
                                            <div className="flex-1 min-w-0">
                                                <h5 className="text-xs font-bold text-gray-800 group-hover:text-primary transition-colors line-clamp-2 leading-tight">
                                                    {product.name}
                                                </h5>
                                                <div className="flex items-baseline gap-1.5 mt-1">
                                                    <span className="text-xs font-extrabold text-red-600">
                                                        Rs. {lowestPrice.toLocaleString()}{highestPrice > lowestPrice ? ` – ${highestPrice.toLocaleString()}` : ""}
                                                    </span>
                                                    {hasDiscount && (
                                                        <span className="text-xs text-gray-400 line-through">
                                                            Rs. {product.regularPrice.toLocaleString()}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-gray-700">
                                                    {!product.inStock && <span>Out of stock</span>}
                                                    {product.requiresPrescription === true && <span>Prescription required</span>}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : !loading && !isPlaceholderData ? (
                            <div className="py-8 text-center bg-gray-50 rounded-xl border border-dashed border-gray-200">
                                <Package size={28} className="mx-auto text-gray-300 mb-2" />
                                <p className="text-xs font-bold text-gray-700">
                                    No matching products found
                                </p>
                                <p className="text-xs text-gray-400 mt-0.5">
                                    Try searching by generic name, brand, or therapeutic category
                                </p>
                            </div>
                        ) : null}
                    </div>

                    {/* Section 4: Trending Categories */}
                    {matchingCategories.length > 0 && (
                        <div className="space-y-3 pt-4">
                            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                                <Layers size={13} className="text-primary" />
                                {debouncedQuery ? "Matching Categories" : "Trending Categories"}
                            </h4>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {matchingCategories.map((cat) => (
                                    <button
                                        key={cat._id || cat.name}
                                        onClick={() => handleCategoryClick(cat)}
                                        className="flex items-center gap-2 p-2 rounded-xl bg-white hover:bg-primary-pale border border-gray-200/90 hover:border-primary/50 transition-all text-left group cursor-pointer shadow-2xs"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center shrink-0 p-0.5 overflow-hidden">
                                            <img
                                                src={getImageUrl(cat.image, "category")}
                                                alt={cat.name}
                                                onError={(e) => handleImageError(e, "category")}
                                                className="w-full h-full object-contain"
                                            />
                                        </div>
                                        <span className="text-xs font-semibold text-gray-700 group-hover:text-primary truncate">
                                            {cat.name}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* -- 3. Modal Footer -- */}
                {debouncedQuery && (
                    <div className="p-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                        <span className="min-w-0 break-words pr-3 text-xs text-gray-600">
                            Search for <span className="font-bold text-gray-800">"{searchTerm.trim()}"</span>
                        </span>
                        <button
                            onClick={handleSubmitSearch}
                            className="shrink-0 px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                        >
                            View All Results <ChevronRight size={13} />
                        </button>
                    </div>
                )}
            </div>
        </div>
    , document.body);
}

export default function SearchModal({ isOpen, onClose }) {
    return isOpen ? <OpenSearchModal onClose={onClose} /> : null;
}
