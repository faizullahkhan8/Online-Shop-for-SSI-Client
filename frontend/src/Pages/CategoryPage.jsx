import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import apiClient from "../api/apiClient";
import ProductListPage from "./ProductListPage";
import { categoryPath } from "../utils/categoryPath";
import { ProductGridSkeleton } from "../Components/UI/Skeleton";

export default function CategoryPage() {
    const { slug } = useParams();
    const location = useLocation();
    const query = useQuery({
        queryKey: ["categories", "page", slug],
        queryFn: async ({ signal }) => (await apiClient.get("/categories/page/" + encodeURIComponent(slug), { signal })).data,
        retry: (attempt, error) => attempt === 0 && (!error.response || error.response.status >= 500),
    });
    if (query.isPending) return <div className="site-shell py-8" aria-label="Loading category"><ProductGridSkeleton count={8} /></div>;
    if (query.isError) {
        const missing = query.error.response?.status === 404;
        return <div className="site-shell py-10">
            <h1 className="text-2xl font-bold">{missing ? "Category unavailable" : "Could not load the category"}</h1>
            <div className="mt-4 flex flex-wrap gap-4">
                <Link to="/categories" className="font-semibold text-primary-dark hover:underline">Browse all categories</Link>
                {!missing && <button type="button" className="font-semibold text-primary-dark underline" onClick={() => query.refetch()}>Retry</button>}
            </div>
        </div>;
    }
    const target = categoryPath(query.data.category);
    if (location.pathname !== target) return <Navigate replace to={target + location.search + location.hash} />;
    return <ProductListPage key={query.data.category._id} scope={query.data} />;
}
