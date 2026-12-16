import { Link, useParams } from "react-router-dom";
import { useGetAllCategories } from "../api/hooks/category.api.js";
import { ProductGridSkeleton } from "../Components/UI/Skeleton.jsx";
import { buildCategoryDirectory, findCategoryTrail } from "../utils/categoryDirectory.js";
import ProductListPage from "./ProductListPage.jsx";

export default function CategoryPage() {
    const { slug } = useParams();
    const { data, loading, error, getAllCategories } = useGetAllCategories();
    if (loading) return <div className="site-shell py-8" aria-label="Loading category"><ProductGridSkeleton count={8} /></div>;

    const categories = data?.categories || [];
    const target = categories.find(category => category.slug === slug);
    const category = target && findCategoryTrail(buildCategoryDirectory(categories), target._id).at(-1);
    if (category) return <ProductListPage key={category._id} category={category} />;
    return <div className="site-shell py-10">
        <h1 className="text-2xl font-bold">{error ? "Could not load the category" : "Category unavailable"}</h1>
        <div className="mt-4 flex flex-wrap gap-4">
            <Link to="/categories" className="font-semibold text-primary-dark hover:underline">Browse all categories</Link>
            {error && <button type="button" className="font-semibold text-primary-dark underline" onClick={() => getAllCategories()}>Retry</button>}
        </div>
    </div>;
}
