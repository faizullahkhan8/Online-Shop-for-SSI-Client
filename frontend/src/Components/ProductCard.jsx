import { productPath } from "../utils/productPath";
import { Loader2 } from "lucide-react";
import { usePendingActions } from "../hooks/usePendingActions";
import { memo, useCallback, useMemo } from "react";
import { Star, Heart, ShoppingCart, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { addToCart } from "../store/slices/cartSlice";
import { useGetWishlist, useAddToWishlist, useRemoveFromWishlist } from "../api/hooks/user.api";
import { toast } from "react-toastify";
import { getSizedImage, handleImageError } from "../utils/imageHelper";

const ProductCard = ({ product }) => {
    const { data } = useGetWishlist();
    const { pending, run } = usePendingActions();
    const { addToWishlist } = useAddToWishlist();
    const { removeFromWishlist } = useRemoveFromWishlist();
    const dispatch = useDispatch();
    const navigate = useNavigate();

    const productId = product?._id || product?.id;

    const isInWishlist = useMemo(() => {
        const wishlistItems = data?.wishlist || [];
        if (!wishlistItems?.length || !productId) return false;
        return wishlistItems.some((item) => {
            const id = item._id || item.id || item;
            return id?.toString() === productId?.toString();
        });
    }, [data?.wishlist, productId]);

    const stock = Number(product?.stock) || 0;
    const isOutOfStock = !(product?.inStock ?? (stock > 0));

    const handleAddToCart = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!product || isOutOfStock) return;
        if (product.hasOptions ?? (product.variants || []).some(variant => variant.active !== false)) {
            navigate(productPath(product));
            return;
        }
        dispatch(addToCart({ ...product, quantity: 1 }));
        toast.success(`${product?.name || "Product"} added to cart!`);
    }, [product, productId, isOutOfStock, dispatch, navigate]);

    const handleWishlist = useCallback(async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!productId) return;
        await run(productId, "Saving wishlist…", async () => {
            const result = await (isInWishlist ? removeFromWishlist(productId) : addToWishlist(productId));
            if (!result?.success) return;
            if (isInWishlist) toast.info("Removed from wishlist");
            else toast.success("Added to wishlist");
        });
    }, [productId, isInWishlist, addToWishlist, removeFromWishlist, run]);

    const variantPrices = (product?.variants || [])
        .filter((variant) => variant.active !== false)
        .map((variant) => Number(variant.price))
        .filter(Number.isFinite);
    const lowestVariantPrice = variantPrices.length ? Math.min(...variantPrices) : null;
    const highestVariantPrice = product?.effectiveMaxPrice ?? (variantPrices.length ? Math.max(...variantPrices) : null);
    const hasVariantPriceRange = highestVariantPrice > Number(product?.effectivePrice ?? lowestVariantPrice);
    const rawPrice = product?.regularPrice ?? lowestVariantPrice ?? Number(product?.price || 0);
    const rawEffectivePrice =
        product?.effectivePrice !== undefined && product?.effectivePrice !== null
            ? Number(product.effectivePrice)
            : rawPrice;

    const isDiscounted = rawEffectivePrice < rawPrice;
    const displayPrice = rawEffectivePrice;
    const strikePrice = isDiscounted ? rawPrice : null;

    let discountBadgeText = "SALE";
    if (isDiscounted) {
        if (product?.promotion?.discountType === "PERCENTAGE" && product?.promotion?.discountValue) {
            discountBadgeText = `-${product.promotion.discountValue}%`;
        } else if (rawPrice > 0) {
            const pct = Math.round(((rawPrice - rawEffectivePrice) / rawPrice) * 100);
            discountBadgeText = `-${pct}%`;
        }
    }

    const ratingVal = Number(product?.averageRating || 0);
    const hasRating = Number(product?.reviewCount) > 0 && ratingVal > 0;

    const image = getSizedImage(product?.image, "product", [240, 360, 480], "(max-width: 639px) 45vw, 240px");

    const brandOrCategory = useMemo(() => {
        const vendorName = product?.vendor?.name || (typeof product?.vendor === 'string' ? product?.vendor : null);
        const categoryName = product?.category?.name || (typeof product?.category === 'string' ? product?.category : null);
        return vendorName || categoryName || "Zada Pick";
    }, [product?.vendor, product?.category]);

    return (
        <div
            className="product-card-enter group relative flex flex-col h-full bg-white rounded-3xl border-2 border-transparent hover:border-primary-light p-3 shadow-sm hover:shadow-xl hover:shadow-primary-pale/40 transition-all duration-300"
        >
            {/* Top Image Box */}
            <div className={`relative aspect-square w-full bg-gray-50/80 rounded-2xl overflow-hidden mb-4 flex items-center justify-center transition-colors duration-300 ${!isOutOfStock ? "group-hover:bg-primary-pale/30" : "opacity-80"}`}>
                {/* Out of Stock Overlay */}
                {isOutOfStock && (
                    <div className="absolute inset-0 bg-white/40 backdrop-blur-[1px] z-20 flex items-center justify-center pointer-events-none">
                        <span className="bg-red-500 text-white font-black text-xs uppercase tracking-widest px-2.5 py-1 rounded-md shadow-sm border border-white">
                            Out of Stock
                        </span>
                    </div>
                )}
                {/* Discount Badge */}
                {isDiscounted && (
                    <div className="absolute top-3 left-3 z-10 bg-amber-400 text-amber-900 font-black text-xs uppercase tracking-wider px-2 py-1 rounded-lg shadow-sm">
                        {discountBadgeText}
                    </div>
                )}

                {/* Wishlist Button */}
                <button
                    aria-label={`${isInWishlist ? "Remove" : "Save"} ${product?.name || "product"} ${isInWishlist ? "from" : "to"} wishlist`}
                    aria-pressed={isInWishlist}
                    disabled={Boolean(pending[productId])}
                    aria-busy={Boolean(pending[productId])}
                    onClick={handleWishlist}
                    className="absolute top-3 right-3 z-30 w-11 h-11 rounded-full bg-white/90 backdrop-blur-sm shadow-sm flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-white transition-all hover:scale-110 active:scale-95 cursor-pointer"
                >
                    {pending[productId]
                        ? <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" />
                        : <Heart
                        size={16}
                        className={isInWishlist ? "text-red-500 fill-red-500" : ""}
                    />}
                </button>
                <span role="status" className="sr-only">{pending[productId]}</span>

                <Link
                    to={productPath(product)}
                    className="w-full h-full flex items-center justify-center p-4"
                >
                    <img
                        {...image}
                        alt={product?.name || "Product"}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-contain mix-blend-multiply group-hover:scale-110 transition-transform duration-500"
                        onError={(e) => handleImageError(e, "product")}
                    />
                </Link>
            </div>

            {/* Info Section */}
            <div className="flex flex-col flex-1 px-1.5 pb-1">
                {/* Brand & Rating Line */}
                <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest truncate pr-2 group-hover:text-primary transition-colors">
                        {brandOrCategory}
                    </span>
                    {hasRating ? <div aria-label={`${ratingVal.toFixed(1)} out of 5 from ${product.reviewCount} reviews`} className="flex items-center gap-1 bg-amber-50 px-1.5 py-0.5 rounded-md">
                        <Star size={10} className="text-amber-400 fill-amber-400" />
                        <span className="text-xs font-black text-amber-600">
                            {ratingVal.toFixed(1)}
                        </span>
                    </div> : <span className="text-xs text-gray-500 whitespace-nowrap">No reviews</span>}
                </div>

                {/* Product Title */}
                <Link
                    to={productPath(product)}
                    className="text-sm font-semibold text-gray-900 leading-snug line-clamp-2 mb-3 group-hover:text-primary-dark transition-colors"
                    style={{ minHeight: '2.5rem' }}
                >
                    {product?.name || "Unnamed Product"}
                </Link>

                {product?.requiresPrescription === true && <p className="mb-2 text-xs font-medium text-primary-dark">Prescription required</p>}

                {/* Price & Action Button */}
                <div className="mt-auto flex items-end justify-between">
                    <div className="flex flex-col">
                        {strikePrice && (
                            <span className="text-xs font-bold text-gray-400 line-through leading-none mb-1">
                                Rs {strikePrice.toLocaleString()}
                            </span>
                        )}
                        <div className="flex items-baseline gap-1">
                            <span className="text-xs font-black text-primary uppercase tracking-wider">Rs</span>
                            <span className="text-lg font-black text-gray-900 leading-none group-hover:text-primary-dark transition-colors">
                                {displayPrice.toLocaleString()}
                            </span>
                            {hasVariantPriceRange && (
                                <span className="text-sm font-black text-gray-700 leading-none">
                                    – Rs {highestVariantPrice.toLocaleString()}
                                </span>
                            )}
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleAddToCart}
                        disabled={isOutOfStock}
                        className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all shadow-sm ${
                            isOutOfStock
                            ? "bg-gray-100 text-gray-400 cursor-not-allowed pointer-events-none"
                            : "bg-primary-pale text-primary-dark hover:bg-primary hover:text-white hover:shadow-md hover:-translate-y-0.5 cursor-pointer"
                        }`}
                        aria-label={isOutOfStock ? `${product?.name}: Out of stock` : `Add ${product?.name} to cart`}
                        title={isOutOfStock ? "Out of Stock" : "Add to Cart"}
                    >
                        <Plus size={20} strokeWidth={2.5} className={isOutOfStock ? "pointer-events-none" : ""} />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default memo(ProductCard);
