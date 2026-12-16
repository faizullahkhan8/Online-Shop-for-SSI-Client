import { useId } from "react";
import { ShoppingBag } from "lucide-react";
import { useStore } from "react-redux";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { useFeaturedProduct } from "../../api/hooks/homePage.api.js";
import { addToCart } from "../../store/slices/cartSlice";
import { getSizedImage, handleImageError, PLACEHOLDERS } from "../../utils/imageHelper";
import { productPath } from "../../utils/productPath";
import "./featuredProductSection.css";

const formatPrice = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });

export default function FeaturedProductSection({ config = {}, preview = false }) {
    const titleId = useId();
    const store = useStore();
    const { productId, badge, shortDescription } = config;
    const { data: product, isLoading } = useFeaturedProduct(productId);

    if (!product) {
        if (!preview && !isLoading) return null;
        return (
            <section className="site-shell featured-product">
                <div className="featured-product__empty" role="status">
                    {isLoading ? "Loading featured product…" :
                        productId ? "Featured product unavailable" : "Select a product to see it here."}
                </div>
            </section>
        );
    }

    const path = productPath(product);
    const price = product.effectivePrice ?? product.price;
    const maxPrice = product.effectiveMaxPrice;
    const regularPrice = product.regularPrice ?? product.price;
    const hasRange = maxPrice > price;
    const onSale = !hasRange && regularPrice > price;
    const soldOut = !product.inStock;
    const actionLabel = soldOut ? "Out of stock" : product.hasOptions ? "Choose options" : "Add to Cart";

    const addProduct = () => {
        const quantityInCart = () => store.getState().cart.items
            .find(item => (item.cartKey || item._id) === product._id)?.quantity ?? 0;
        const previousQuantity = quantityInCart();
        store.dispatch(addToCart({ ...product, quantity: 1 }));
        if (quantityInCart() > previousQuantity) {
            toast.success(`${product.name} added to cart!`);
        } else {
            toast.info("The cart already has the available quantity.");
        }
    };

    const image = getSizedImage(product.image, "product", [320, 480, 720], "(min-width: 768px) 425px, 100vw");
    const actionContent = <><ShoppingBag size={17} aria-hidden="true" />{actionLabel}</>;

    return (
        <section className="site-shell featured-product" aria-labelledby={titleId}>
            <div className="featured-product__card">
                <div className="featured-product__media">
                    <img key={image.src} {...image} alt={product.name} loading="lazy" decoding="async"
                        onError={event => {
                            const target = event.currentTarget;
                            if (target.getAttribute("src") === PLACEHOLDERS.product) return;
                            target.removeAttribute("srcset");
                            handleImageError(event, "product");
                        }} />
                </div>
                <div className="featured-product__content">
                    <svg className="featured-product__watermark" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
                        <path d="M97,45 C65,10 10,18 16,72 C20,104 65,114 92,122 C60,130 34,158 56,184 C74,200 96,166 99,134 Z" fill="#0d2137" />
                        <path d="M103,45 C135,10 190,18 184,72 C180,104 135,114 108,122 C140,130 166,158 144,184 C126,200 104,166 101,134 Z" fill="#3b8754" />
                        <path d="M98,42 Q88,22 80,18 M102,42 Q112,22 120,18" stroke="#0d2137" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                    </svg>
                    <div className="featured-product__details">
                        {badge && <p className="featured-product__badge">{badge}</p>}
                        <h2 id={titleId} className="featured-product__title">
                            {preview ? product.name : <Link to={path}>{product.name}</Link>}
                        </h2>
                        {shortDescription && <p className="featured-product__description">{shortDescription}</p>}
                        <div className="featured-product__footer">
                            <p className="featured-product__prices">
                                <span className="featured-product__price">
                                    Rs {formatPrice.format(price)}
                                    {hasRange && ` – Rs ${formatPrice.format(maxPrice)}`}
                                </span>
                                {onSale && <del><span className="sr-only">Original price </span>Rs {formatPrice.format(regularPrice)}</del>}
                            </p>
                            {!preview && !soldOut && product.hasOptions ? (
                                <Link className="featured-product__action" to={path}>{actionContent}</Link>
                            ) : (
                                <button type="button" className="featured-product__action" disabled={preview || soldOut}
                                    data-sold-out={soldOut || undefined} onClick={addProduct}>
                                    {actionContent}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
