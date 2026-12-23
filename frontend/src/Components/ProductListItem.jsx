import { productPath } from "../utils/productPath";
import { Loader2 } from "lucide-react";
import { usePendingActions } from "../hooks/usePendingActions";
import { memo, useCallback, useMemo } from "react";
import {
    Heart,
    Star,
    ShoppingCart,
    ArrowRight,
    ShieldCheck,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { addToCart } from "../store/slices/cartSlice";
import { useGetWishlist, useAddToWishlist, useRemoveFromWishlist } from "../api/hooks/user.api";
import { toast } from "react-toastify";
import { getSizedImage, handleImageError } from "../utils/imageHelper";

const ProductListItem = ({ product }) => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { data } = useGetWishlist();
    const { pending, run } = usePendingActions();
    const { addToWishlist } = useAddToWishlist();
    const { removeFromWishlist } = useRemoveFromWishlist();

    const productId = product?._id || product?.id;

    const isInWishlist = useMemo(() => {
        const wishlistItems = data?.wishlist || [];
        if (!wishlistItems?.length || !productId) return false;
        return wishlistItems.some((i) => {
            const id = i._id || i.id || i;
            return id?.toString() === productId?.toString();
        });
    }, [data?.wishlist, productId]);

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

    const stock = Number(product?.stock) || 0;
    const isOutOfStock = !(product?.inStock ?? (stock > 0));

    const handleAddToCart = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!product || isOutOfStock) return;
        if (product.hasOptions ?? (product.variants || []).some(variant => variant.active !== false)) { navigate(productPath(product)); return; }
        dispatch(addToCart({ ...product, quantity: 1 }));
        toast.success(`${product?.name || "Product"} added to cart!`);
    }, [product, productId, isOutOfStock, dispatch, navigate]);

    const rawPrice = Number(product?.regularPrice ?? product?.price ?? 0);
    const rawEffectivePrice =
        product?.effectivePrice !== undefined && product?.effectivePrice !== null
            ? Number(product.effectivePrice)
            : rawPrice;

    const isDiscounted = rawEffectivePrice < rawPrice;
    const displayPrice = rawEffectivePrice;
    const strikePrice = isDiscounted ? rawPrice : null;

    const ratingVal = Number(product?.averageRating || 0);
    const hasRating = Number(product?.reviewCount) > 0 && ratingVal > 0;
    const roundedRating = Math.min(5, Math.max(0, Math.round(ratingVal)));

    const image = getSizedImage(product?.image, "product", [240, 360, 540], "180px");

    return (
        <div className="group bg-white border border-gray-200/90 rounded-2xl p-4 flex flex-col md:flex-row gap-5 hover:border-primary/50 hover:shadow-md transition-all relative">
            <div className="w-full md:w-48 h-48 bg-primary-pale rounded-xl flex-shrink-0 flex items-center justify-center relative p-3 overflow-hidden border border-gray-100/90">
                <Link to={productPath(product)} className="w-full h-full flex items-center justify-center">
                    <img
                        {...image}
                        alt={product?.name || "Product"}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => handleImageError(e, "product")}
                        className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                </Link>
                <button
                    type="button"
                    disabled={Boolean(pending[productId])}
                    aria-busy={Boolean(pending[productId])}
                    onClick={handleWishlist}
                    aria-label={isInWishlist ? "Remove from wishlist" : "Add to wishlist"}
                    className={`absolute top-2.5 right-2.5 w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer ${
                        isInWishlist
                            ? "bg-rose-50 text-rose-500 border border-rose-200 shadow-2xs"
                            : "bg-white/90 text-gray-400 hover:text-rose-500 hover:bg-white shadow-2xs border border-gray-200"
                    }`}
                >
                    {pending[productId]
                        ? <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" />
                        : <Heart
                        size={13}
                        fill={isInWishlist ? "currentColor" : "none"}
                    />}
                </button>
                <span role="status" className="sr-only">{pending[productId]}</span>
            </div>

            <div className="flex-1 flex flex-col justify-between">
                <div>
                    <div className="flex justify-between items-start mb-2">
                        <div className="space-y-1">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-[#74AA34] bg-[#EDF6E5] px-2 py-0.5 rounded-md">
                                {product?.category?.name || "Healthcare"}
                            </span>
                            <Link to={productPath(product)}>
                                <h3 className="text-base font-bold text-gray-900 group-hover:text-primary transition-colors mt-1">
                                    {product?.name || "Healthcare Product"}
                                </h3>
                            </Link>
                        </div>
                    </div>

                    <div className="flex items-center gap-4 mb-3">
                        <div className="flex items-baseline gap-2">
                            <span className="font-mono text-lg font-bold text-gray-900">
                                Rs. {displayPrice?.toLocaleString()}{product.effectiveMaxPrice > displayPrice ? ` – ${product.effectiveMaxPrice.toLocaleString()}` : ""}
                            </span>
                            {strikePrice && (
                                <span className="font-mono text-xs text-gray-400 line-through">
                                    Rs. {strikePrice?.toLocaleString()}
                                </span>
                            )}
                        </div>
                        <div className="h-4 w-[1px] bg-gray-200" />
                        <div className="flex items-center gap-1.5">
                            <div className="flex text-amber-400">
                                {[...Array(5)].map((_, i) => (
                                    <Star
                                        key={i}
                                        size={11}
                                        fill={i < roundedRating ? "currentColor" : "none"}
                                        className={
                                            i < roundedRating
                                                ? "text-amber-400"
                                                : "text-gray-200"
                                        }
                                    />
                                ))}
                            </div>
                            <span className="font-mono text-xs font-semibold text-gray-600">
                                {hasRating ? `${ratingVal.toFixed(1)} (${product.reviewCount})` : "No reviews"}
                            </span>
                        </div>
                    </div>

                    {product?.requiresPrescription === true && <p className="mb-2 text-xs font-medium text-primary-dark">Prescription required</p>}
                    {product?.description && (
                        <p className="text-gray-600 text-xs sm:text-sm leading-relaxed line-clamp-2 mb-4 max-w-xl">{product.description}</p>
                    )}
                </div>

                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 px-2 py-0.5 bg-primary-pale rounded-md border border-primary-light">
                            <ShieldCheck
                                size={13}
                                className="text-primary"
                            />
                            <span className="text-xs font-bold text-[#3E6913]">
                                100% Genuine
                            </span>
                        </div>
                        {isOutOfStock ? (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-0.5 rounded-md">
                                Out of Stock
                            </span>
                        ) : (
                            <span className="text-xs text-gray-500 font-medium">
                                In Stock
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5">
                        <Link
                            to={productPath(product)}
                            className="flex items-center gap-1 text-xs font-bold text-primary hover:text-primary-dark uppercase tracking-wider transition-colors group/link"
                        >
                            Details
                            <ArrowRight
                                size={12}
                                className="group-hover/link:translate-x-0.5 transition-transform"
                            />
                        </Link>
                        <button
                            type="button"
                            onClick={handleAddToCart}
                            disabled={isOutOfStock}
                            className={`flex items-center gap-1.5 text-white text-xs font-bold uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all shadow-2xs ${
                                isOutOfStock
                                    ? "bg-gray-300 cursor-not-allowed"
                                    : "bg-primary hover:bg-primary-dark active:bg-primary-deep cursor-pointer"
                            }`}
                        >
                            <ShoppingCart size={14} />
                            <span>{isOutOfStock ? "Out of Stock" : "Add to Cart"}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default memo(ProductListItem);
