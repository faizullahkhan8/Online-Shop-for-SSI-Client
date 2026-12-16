import { Link } from "react-router-dom";
import { categoryPath } from "../utils/categoryPath";
import { formatCategoryName } from "../utils/categoryDirectory";

export default function CatalogCategoryHeading({ scope }) {
    const name = formatCategoryName(scope.category.name);
    return <>
        <nav aria-label="Breadcrumb" className="mb-5 text-xs text-gray-600">
            <ol className="flex flex-wrap items-center gap-2">
                <li><Link to="/" className="rounded py-1 hover:text-primary-dark">Home</Link></li>
                <li><Link to="/categories" className="rounded py-1 hover:text-primary-dark">All categories</Link></li>
                {scope.ancestors.map(parent => <li key={parent._id}>
                    <Link to={categoryPath(parent)} className="rounded py-1 hover:text-primary-dark">{formatCategoryName(parent.name)}</Link>
                </li>)}
                <li aria-current="page">{name}</li>
            </ol>
        </nav>
        <header className="mb-6 border-b border-gray-200 pb-6">
            <h1 className="break-words text-3xl font-bold tracking-tight text-gray-900 lg:text-4xl">{name}</h1>
            {scope.children.length > 0 && <nav aria-label="Subcategories" className="mt-4">
                <ul className="flex flex-wrap gap-2">
                    {scope.children.map(child => <li key={child._id}>
                        <Link to={categoryPath(child)} className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-primary-dark hover:bg-primary-pale">
                            {formatCategoryName(child.name)}
                        </Link>
                    </li>)}
                </ul>
            </nav>}
        </header>
    </>;
}
