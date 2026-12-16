import { useRef } from "react";
import SectionHeader from "./SectionHeader";
import ProductCard from "../ProductCard";
import { ProductGridSkeleton } from "../UI/Skeleton";
import useScrollReveal from "../../hooks/useScrollReveal";
import { useCatalogProducts } from "../../api/hooks/product.api";

export function CategoryProductsGrid({ config, query, preview }) {
    const { data, loading, error, refetch } = useCatalogProducts(query);
    const products = data?.products || [];
    if (!loading && !products.length && !preview) return null;

    const ctaLink = !config.ctaLink || config.ctaLink === "/products"
        ? "/products?" + new URLSearchParams({
            category: query.category,
            ...(query.onSale ? { onSale: query.onSale } : {}),
        })
        : config.ctaLink;
    return <ProductsGrid config={{ ...config, ctaLink }} products={products} loading={loading}
        sliceRange={[0, query.limit]} empty={preview && (
            <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
                {error ? (
                    <p role="alert">Could not load products for this category.{" "}
                        <button type="button" onClick={() => refetch()} className="min-h-11 font-semibold text-primary-dark underline">Try again</button>
                    </p>
                ) : <p>No products match this category and source.</p>}
            </div>
        )} />;
}

const ProductsGrid = ({ config, products, sliceRange = [0, 6], loading = false, empty = null }) => {
    const gridRef = useRef(null);
    const displayProducts = products?.slice(sliceRange[0], sliceRange[1]) || [];
    const productIds = displayProducts.map(product => product._id || product.id).join(",");
    useScrollReveal(gridRef, ".product-card-enter", productIds);
    const isEmpty = !loading && displayProducts.length === 0;

    return (
        <section className="site-shell mt-14">
            <SectionHeader
                title={config.title}
                subtitle={config.subtitle}
                cta={config.ctaText}
                ctaPath={config.ctaLink}
            />
            {loading ? (
                <ProductGridSkeleton count={sliceRange[1] - sliceRange[0]} />
            ) : isEmpty ? empty : (
                <div ref={gridRef} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                    {displayProducts.map((prod) => (
                        <ProductCard key={prod._id || prod.id} product={prod} />
                    ))}
                </div>
            )}
        </section>
    );
};

export default ProductsGrid;
