import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import apiClient from "../../api/apiClient";
import SectionHeader from "./SectionHeader";
import ProductCard from "../ProductCard";
import "./selectedProductsRail.css";

const unchangedWindow = (previous, next) =>
    previous.first === next.first && previous.last === next.last && previous.size === next.size
    && previous.before === next.before && previous.after === next.after;

function useRailBatch(productIds, batch, size) {
    const ids = batch < 0 ? [] : productIds.slice(batch * size, (batch + 1) * size);
    return useQuery({
        queryKey: ["homepage", "product-cards", ids],
        enabled: ids.length > 0,
        staleTime: 120_000,
        gcTime: 15 * 60_000,
        retry: false,
        queryFn: async ({ signal }) => {
            const { data } = await apiClient.get("/homepage/product-cards", { params: { ids: ids.join(",") }, signal });
            return Object.fromEntries(data.products.map(product => [String(product._id), product]));
        },
    });
}

export default function SelectedProductsRail({ config, productIds }) {
    const railId = useId();
    const railRef = useRef(null);
    const [nearby, setNearby] = useState(() => typeof window !== "undefined" && !window.IntersectionObserver);
    const [focusedIndex, setFocusedIndex] = useState(-1);
    const [view, setView] = useState({ first: 0, last: 1, size: 2, before: false, after: false });

    useEffect(() => {
        const rail = railRef.current;
        if (!window.IntersectionObserver) return;
        const observer = new IntersectionObserver(([entry]) => setNearby(entry.isIntersecting), { rootMargin: "180px 0px" });
        observer.observe(rail);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const rail = railRef.current;
        let frame = 0;
        const measure = () => {
            const firstCard = rail.firstElementChild;
            if (!firstCard || !rail.clientWidth) return;
            const style = getComputedStyle(rail);
            const gap = Number.parseFloat(style.columnGap) || 0;
            const step = firstCard.getBoundingClientRect().width + gap;
            const size = Number(style.getPropertyValue("--visible-cards")) || 2;
            const first = Math.max(0, Math.floor((rail.scrollLeft + 1) / step));
            const last = Math.min(productIds.length - 1, Math.ceil((rail.scrollLeft + rail.clientWidth - 1) / step) - 1);
            const next = {
                first, last, size,
                before: rail.scrollLeft > 2,
                after: rail.scrollLeft + rail.clientWidth + 2 < rail.scrollWidth,
            };
            setView(previous => unchangedWindow(previous, next) ? previous : next);
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = window.ResizeObserver ? new ResizeObserver(schedule) : null;
        observer?.observe(rail);
        rail.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        measure();
        return () => {
            cancelAnimationFrame(frame);
            observer?.disconnect();
            rail.removeEventListener("scroll", schedule);
            window.removeEventListener("resize", schedule);
        };
    }, [productIds.length]);

    const batchOf = index => Math.floor(index / view.size);
    const start = batchOf(view.first);
    const end = batchOf(view.last);
    const firstBatch = nearby ? start : -1;
    const lastBatch = nearby && end !== start ? end : -1;
    const focusedBatch = focusedIndex >= 0 && focusedIndex < productIds.length ? batchOf(focusedIndex) : -1;
    const firstQuery = useRailBatch(productIds, firstBatch, view.size);
    const lastQuery = useRailBatch(productIds, lastBatch, view.size);
    const focusedQuery = useRailBatch(productIds,
        focusedBatch === firstBatch || focusedBatch === lastBatch ? -1 : focusedBatch, view.size);
    const byBatch = new Map([[focusedBatch, focusedQuery], [lastBatch, lastQuery], [firstBatch, firstQuery]]);

    const move = direction => {
        const rail = railRef.current;
        const firstCard = rail.firstElementChild;
        if (!firstCard) return;
        const gap = Number.parseFloat(getComputedStyle(rail).columnGap) || 0;
        const step = firstCard.getBoundingClientRect().width + gap;
        const target = Math.round(rail.scrollLeft / step) + direction * view.size;
        rail.scrollTo({ left: target * step, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    };
    const hasOverflow = view.before || view.after;

    return (
        <section className="site-shell mt-14" aria-label={config.title || "Selected products"}>
            <SectionHeader title={config.title} subtitle={config.subtitle} cta={config.ctaText} ctaPath={config.ctaLink} />
            <div className="selected-products-rail">
                <button type="button" className="selected-products-rail__arrow selected-products-rail__arrow--previous"
                    hidden={!hasOverflow} disabled={!view.before} aria-controls={railId} aria-label="Previous products"
                    onClick={() => move(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
                <ul ref={railRef} id={railId} className="selected-products-rail__track" tabIndex={0}
                    aria-label="Scrollable products"
                    onKeyDown={event => {
                        if (event.target !== event.currentTarget || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                        event.preventDefault();
                        move(event.key === "ArrowLeft" ? -1 : 1);
                    }}>
                    {productIds.map((id, index) => {
                        const batch = batchOf(index);
                        const query = byBatch.get(batch);
                        const shown = (nearby && index >= view.first && index <= view.last) || index === focusedIndex;
                        const product = shown ? query?.data?.[id] : null;
                        const failed = shown && query?.isError && index === Math.max(view.first, batch * view.size);
                        return (
                            <li key={id} className="selected-products-rail__slot"
                                onFocus={() => setFocusedIndex(index)}
                                onBlur={event => {
                                    if (!event.currentTarget.contains(event.relatedTarget)) setFocusedIndex(-1);
                                }}>
                                {product ? <ProductCard product={product} /> : (
                                    <div className="selected-products-rail__placeholder">
                                        {failed ? (
                                            <div className="selected-products-rail__message">
                                                <p role="status">Products couldn’t load.</p>
                                                <button type="button" onClick={() => query.refetch()}>Retry</button>
                                            </div>
                                        ) : shown && query?.isSuccess ? (
                                            <p className="selected-products-rail__message">Product unavailable</p>
                                        ) : (
                                            <div aria-hidden="true" className="selected-products-rail__placeholder-image" />
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <button type="button" className="selected-products-rail__arrow selected-products-rail__arrow--next"
                    hidden={!hasOverflow} disabled={!view.after} aria-controls={railId} aria-label="Next products"
                    onClick={() => move(1)}><ChevronRight size={20} aria-hidden="true" /></button>
            </div>
        </section>
    );
}
