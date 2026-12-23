import Button from "../../UI/Button";
import Input from "../../UI/Input";
import ProductDetailsBuilder from "../ProductDetailsBuilder.jsx";

const badges = ["Featured", "New Arrival", "Best Seller", "Top Rated", "Special Offer"];

export function slugFromName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function ProductAdditionalDetails({ product, onChange, busy, detailVersion, error, descriptionLimit }) {
    const selected = product.badges ?? [];
    const invalidDetails = error?.field === "details" || error?.field?.startsWith("details.");
    return <details className="rounded-xl border border-gray-200 px-3 sm:px-4" open={error?.field === "slug" || invalidDetails || undefined}>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Additional details</summary>
        <div className="space-y-4 pb-4">
            <div className="grid items-start gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                    <label htmlFor="slug" className="block text-sm font-medium">Slug (URL)</label>
                    <Input id="slug" value={product.slug ?? ""} aria-invalid={error?.field === "slug"}
                        placeholder={slugFromName(product.name || "")} onChange={event => onChange("slug", event.target.value)} />
                    {error?.field === "slug" && <p className="text-sm text-red-700">{error.message}</p>}
                    <Button size="sm" variant="ghost" disabled={!product.name?.trim()} onClick={() => onChange("slug", slugFromName(product.name))}>Auto-generate slug</Button>
                </div>
                <div className="min-w-0 space-y-1">
                    <label htmlFor="productType" className="block text-sm font-medium">Product type</label>
                    <Input id="productType" value={product.productType ?? ""} placeholder="e.g. Tablets" onChange={event => onChange("productType", event.target.value)} />
                </div>
            </div>
            <label className="block text-sm font-medium">Description<textarea className="mt-1 block w-full rounded-xl border border-gray-300 p-3 text-sm" rows={3} maxLength={descriptionLimit}
                value={product.description ?? ""} onChange={event => onChange("description", event.target.value)} /></label>
            <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-2 text-sm font-medium">Product badges</legend>
                {badges.map(badge => <label key={badge} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-gray-50 px-3 text-sm">
                    <input type="checkbox" checked={selected.includes(badge)} onChange={event => onChange("badges", event.target.checked
                        ? [...selected, badge] : selected.filter(item => item !== badge))} />{badge}
                </label>)}
            </fieldset>
            <div className="min-w-0 space-y-2" inert={Boolean(busy)}>
                <h3 className="text-sm font-semibold">Rich description sections</h3>
                {invalidDetails && <p className="text-sm text-red-700">{error.message}</p>}
                <ProductDetailsBuilder key={detailVersion} details={product.details ?? []} onChange={details => onChange("details", details)} />
            </div>
        </div>
    </details>;
}
