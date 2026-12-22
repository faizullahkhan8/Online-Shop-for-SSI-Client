import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import apiClient from "../../api/apiClient";
import SectionHeader from "./SectionHeader";
import SelectedProductsRail from "./SelectedProductsRail";

export default function CategoryProductsRail({ config, query, preview }) {
    const sectionRef = useRef(null);
    const [nearby, setNearby] = useState(() => typeof window !== "undefined" && !window.IntersectionObserver);
    useEffect(() => {
        if (!window.IntersectionObserver) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) {
                setNearby(true);
                observer.disconnect();
            }
        }, { rootMargin: "180px 0px" });
        observer.observe(sectionRef.current);
        return () => observer.disconnect();
    }, []);

    const { data, isPending, isError, refetch } = useQuery({
        queryKey: ["homepage", "category-rail-ids", query],
        enabled: nearby,
        staleTime: 120_000,
        retry: false,
        queryFn: async ({ signal }) => {
            const { data } = await apiClient.get("/products/storefront", { params: { ...query, view: "ids" }, signal, timeout: 10000 });
            return data.productIds;
        },
    });
    const ctaLink = !config.ctaLink || config.ctaLink === "/products"
        ? "/products?" + new URLSearchParams({ category: query.category, ...(query.onSale ? { onSale: query.onSale } : {}) })
        : config.ctaLink;
    const railConfig = { ...config, ctaLink };
    const productIds = Array.isArray(data) ? data : [];

    return <div ref={sectionRef}>
        {productIds.length > 0 ? <SelectedProductsRail config={railConfig} productIds={productIds} /> :
            (isPending || isError || preview) && <section className="site-shell mt-14" aria-label={config.title || "Category products"}>
                <SectionHeader title={config.title} subtitle={config.subtitle} cta={config.ctaText} ctaPath={ctaLink} />
                {isPending ? <ul className="selected-products-rail__track" aria-busy="true" aria-label="Loading products">
                    {Array.from({ length: Math.min(query.limit, 6) }, (_, index) => <li key={index} className="selected-products-rail__slot">
                        <div className="selected-products-rail__placeholder"><div className="selected-products-rail__placeholder-image" /></div>
                    </li>)}
                </ul> : <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
                    {isError ? <p role="alert">Could not load products for this category.{" "}<button type="button" onClick={() => refetch()} className="min-h-11 font-semibold text-primary-dark underline">Try again</button></p>
                        : <p>No products match this category and source.</p>}
                </div>}
            </section>}
    </div>;
}
