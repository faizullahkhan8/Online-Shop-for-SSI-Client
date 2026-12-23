import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, ImageIcon, X } from "lucide-react";
import { toast } from "react-toastify";
import { useCreateProuduct, useProductForEdit, useUpdateProduct } from "../../api/hooks/product.api.js";
import { useGetAllCategories } from "../../api/hooks/category.api.js";
import { useGetAllVendors } from "../../api/hooks/vendor.api.js";
import Section from "../../Components/Admin/ProductFormSection";
import ProductVariantsEditor from "../../Components/Admin/ProductVariantsEditor";
import VariantImagePicker, { ImagePreview } from "../../Components/Admin/VariantImagePicker";
import ProductAdditionalDetails, { slugFromName } from "../../Components/Admin/ProductAdditionalDetails";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import Button from "../../UI/Button.jsx";
import Input from "../../UI/Input.jsx";
import Select from "../../UI/Select.jsx";
import { remapVariantAfterImageRemoval } from "../../utils/variantImages";

const productsPath = "/admin-dashboard/products";
const productSections = [["product-details", "Product details"], ["pricing", "Pricing"], ["images", "Images"], ["inventory", "Inventory"]];
const emptyProduct = {
    _id: "", name: "", slug: "", productType: "", requiresPrescription: "", vendor: "", price: "", minPrice: "", maxPrice: "",
    description: "", details: [], category: "", stock: "", lowStock: "", hasVariants: false, variants: [], badges: [],
    image: null, images: [], isRemoveBg: false,
};

function formValues(product) {
    return { ...emptyProduct, ...product, requiresPrescription: product.requiresPrescription ?? "",
        category: product.category?._id || product.category || "", vendor: product.vendor?._id || product.vendor || "" };
}

function variantTitle(variant, index) {
    return variant.optionValues?.length ? variant.optionValues.join(" / ") : variant.name || "Variant " + (index + 1);
}

function PublishedVariantPricing({ variants, onChange, invalidPrice }) {
    const price = (variant, index) => <Input inputMode="decimal" value={variant.price ?? ""} maxLength={24}
        aria-label={"PKR price for " + variantTitle(variant, index)} aria-invalid={invalidPrice === index}
        onChange={event => onChange(index, "price", event.target.value)} />;
    const active = (variant, index) => <label className="inline-flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={variant.active !== false} aria-label={"Active for " + variantTitle(variant, index)}
            onChange={event => onChange(index, "active", event.target.checked)} /> Active
    </label>;
    return <>
        <div className="hidden overflow-x-auto md:block" role="region" aria-label="Published variants" tabIndex={0}>
            <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-gray-50"><tr>{["Variant", "SKU", "PKR price", "Status"].map(label => <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
                <tbody>{variants.map((variant, index) => <tr key={variant._id} className="border-b border-gray-100">
                    <th scope="row" className="w-1/3 break-words p-2 font-medium">{variantTitle(variant, index)}</th>
                    <td className="max-w-40 break-all p-2">{variant.sku}</td>
                    <td className="w-40 p-2">{price(variant, index)}</td>
                    <td className="p-2">{active(variant, index)}</td>
                </tr>)}</tbody>
            </table>
        </div>
        <div className="space-y-2 md:hidden">{variants.map((variant, index) => <details key={variant._id} className="rounded-xl border border-gray-200"
            open={invalidPrice === index || undefined}>
            <summary className="min-h-11 cursor-pointer break-words px-3 py-3 text-sm font-semibold">{variantTitle(variant, index)}</summary>
            <div className="space-y-2 px-3 pb-3 text-sm">
                <p className="break-all">SKU <span className="font-medium">{variant.sku}</span></p>
                <div><p className="mb-1 font-medium">PKR price</p>{price(variant, index)}</div>
                {active(variant, index)}
            </div>
        </details>)}</div>
    </>;
}

function ProductImages({ product, onUpload, onRemove, onChange, onVariantChange }) {
    const galleryRef = useRef(null);
    const inputRef = useRef(null);
    const gallery = product.images.length ? product.images : product.image ? [product.image] : [];
    return <>
        <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={() => inputRef.current?.click()}><ImageIcon size={16} aria-hidden="true" />
                <span>{gallery.length ? "Add more images" : "Choose images"}</span>
            </Button>
            <input ref={inputRef} type="file" aria-label="Choose product images" hidden multiple accept="image/jpeg,image/png,image/webp" onChange={onUpload} />
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={product.isRemoveBg}
                onChange={event => onChange("isRemoveBg", event.target.checked)} /> Remove background from new images</label>
        </div>
        <p className="text-sm text-gray-600">Add up to five new JPG, PNG or WebP images per save, 5 MB each.</p>
        {gallery.length > 0 && <>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium" aria-live="polite">{gallery.length} {gallery.length === 1 ? "image" : "images"}</p>
                {gallery.length > 1 && <div className="flex gap-2">
                    <Button size="sm" variant="ghost" aria-label="Previous product images" onClick={() => galleryRef.current?.scrollBy({ left: -300 })}><ChevronLeft size={17} aria-hidden="true" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Next product images" onClick={() => galleryRef.current?.scrollBy({ left: 300 })}><ChevronRight size={17} aria-hidden="true" /></Button>
                </div>}
            </div>
            <div ref={galleryRef} role="region" aria-label="Product image previews" tabIndex={0}
                className="flex min-w-0 max-w-full snap-x gap-3 overflow-x-auto overscroll-x-contain rounded-lg pb-2 focus-visible:outline-2 focus-visible:outline-primary-dark">
                {gallery.map((image, index) => <figure key={image.fileId || image._id || index} className="w-32 shrink-0 snap-start space-y-2 sm:w-40">
                    <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                        <ImagePreview image={image} number={index + 1} />
                        {product.images.length > 0 && <button type="button" aria-label={"Remove image " + (index + 1)} onClick={() => onRemove(index)}
                            className="absolute right-1 top-1 grid size-11 place-items-center rounded-lg bg-white/95 text-red-700 shadow-sm hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-primary-dark"><X size={16} aria-hidden="true" /></button>}
                    </div>
                    <figcaption className="text-sm font-medium">Image {index + 1}{index === 0 && " · Cover"}</figcaption>
                </figure>)}
            </div>
        </>}
        {product.variants.map((variant, index) => <details key={variant._id || variant._editorKey} className="rounded-xl border border-gray-200 px-3">
            <summary className="min-h-11 cursor-pointer break-words py-3 text-sm font-semibold">{variantTitle(variant, index)}</summary>
            <div className="pb-3"><VariantImagePicker variant={variant} images={product.images}
                otherVariants={product.variants.filter((_, at) => at !== index)} onChange={indices => onVariantChange(index, "imageIndices", indices)} /></div>
        </details>)}
    </>;
}

export default function AddProductPage() {
    const { id } = useParams();
    const [params] = useSearchParams();
    // Older edit bookmarks still resolve using the ID from the link.
    if (!id && (params.has("product") || params.get("isEditing") === "true")) {
        let legacyId;
        try { legacyId = JSON.parse(params.get("product"))?._id; } catch { /* Invalid legacy URL. */ }
        if (typeof legacyId === "string" && /^[a-f0-9]{24}$/i.test(legacyId)) return <Navigate to={productsPath + "/" + legacyId + "/edit"} replace />;
        return <QueryError message="This edit link is invalid. Open the product from the products list." />;
    }
    if (id && !/^[a-f0-9]{24}$/i.test(id)) return <QueryError message="Invalid product ID. Open the product from the products list." />;
    return <ProductForm key={id || "new"} productId={id} />;
}

function ProductForm({ productId }) {
    const navigate = useNavigate();
    const [product, setProduct] = useState(emptyProduct);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [invalidPrice, setInvalidPrice] = useState(-1);
    const [detailVersion, setDetailVersion] = useState(0);
    const inFlight = useRef(false);
    const hydratedProduct = useRef(null);
    const editing = Boolean(productId);
    const structured = product.catalogMode === "variants";
    const { data: currentProduct, loading: productLoading, error: productError, refetch: refetchProduct } = useProductForEdit(productId);
    const { data: categoriesData, loading: categoriesLoading } = useGetAllCategories();
    const { data: vendorsData, loading: vendorsLoading } = useGetAllVendors();
    const { createProduct } = useCreateProuduct();
    const { updateProduct } = useUpdateProduct();

    useEffect(() => {
        const fresh = currentProduct?.product;
        if (!productLoading && fresh && fresh._id === productId && hydratedProduct.current !== fresh._id) {
            hydratedProduct.current = fresh._id;
            setProduct(formValues(fresh));
        }
    }, [currentProduct, productId, productLoading]);

    const run = async (label, operation) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(label);
        setError("");
        try { await operation(); }
        catch (failure) { setError(failure.response?.data?.message || failure.message || "Something went wrong. Try again."); }
        finally { inFlight.current = false; setBusy(""); }
    };
    const reloadProduct = () => run("Reloading product…", async () => {
        const result = await refetchProduct();
        if (result.error || !result.data?.product) throw new Error("Could not reload the product. Your unsaved changes are still here.");
        setProduct(formValues(result.data.product));
        setInvalidPrice(-1);
        setDetailVersion(version => version + 1);
    });
    const change = (key, value) => setProduct(previous => ({
        ...previous, [key]: value, ...(key === "name" && !editing ? { slug: slugFromName(value) } : {}),
    }));
    const handleField = event => change(event.target.id, event.target.value);
    const upload = event => {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (!files.length) return;
        if (files.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
            toast.error("Choose JPG, PNG or WebP images up to 5 MB each.");
            return;
        }
        if (product.images.filter(image => image instanceof File).length + files.length > 5) {
            toast.error("You can upload up to 5 new images per save. Save these before adding more.");
            return;
        }
        setProduct(previous => ({ ...previous, images: [...previous.images, ...files] }));
    };
    const removeImage = index => setProduct(previous => ({
        ...previous,
        image: previous.images.length === 1 ? null : previous.image,
        images: previous.images.filter((_, at) => at !== index),
        variants: previous.variants.map(variant => remapVariantAfterImageRemoval(variant, index, previous.images.length)),
    }));
    const addVariant = () => setProduct(previous => ({
        ...previous, hasVariants: true,
        variants: [...previous.variants, { _editorKey: crypto.randomUUID(), name: "", color: "", sku: "", price: previous.price || "",
            stock: 0, lowStock: 5, imageIndex: 0, imageIndices: [], active: true }],
    }));
    const updateVariant = (index, key, value) => {
        if (invalidPrice === index && key === "price") setInvalidPrice(-1);
        setProduct(previous => ({
            ...previous,
            variants: previous.variants.map((variant, at) => at === index
                ? { ...variant, [key]: value, ...(key === "imageIndices" ? { imageIndex: value[0] ?? 0 } : {}) }
                : variant),
        }));
    };
    const save = event => {
        event.preventDefault();
        return run("Saving changes…", async () => {
            setInvalidPrice(-1);
            if (structured) {
                const index = product.variants.findIndex(variant => !/^\d+(?:\.\d{1,2})?$/.test(String(variant.price ?? "").trim()));
                if (index >= 0) {
                    setInvalidPrice(index);
                    throw new Error("Enter a valid PKR price for " + variantTitle(product.variants[index], index) + ".");
                }
                if (!product.variants.some(variant => variant.active !== false)) throw new Error("Keep at least one variant active.");
            }
            if (product.catalogMode && !product.images.length) throw new Error("Keep at least one cover image.");
            const { image, images, ...data } = product;
            const newImages = images.filter(entry => entry instanceof File);
            const retainedImages = images.filter(entry => !(entry instanceof File));
            data.images = retainedImages;
            data.variants = product.variants.map(({ _editorKey, stock, ...variant }) => editing && variant._id ? variant : { ...variant, stock });
            if (editing) {
                delete data.stock;
                data.revision = product.revision || 0;
                // Keep the listing cover in sync with the first remaining stored image.
                if (retainedImages.length) {
                    data.image = retainedImages[0].filePath;
                    data.imagekitFileId = retainedImages[0].fileId;
                } else if (!newImages.length && currentProduct?.product?.images?.length) {
                    data.image = "";
                    data.imagekitFileId = "";
                }
            } else if (!newImages.length && !image) {
                throw new Error("Please select at least one image.");
            }
            const form = new FormData();
            for (const file of newImages) form.append("images", file);
            form.append("data", JSON.stringify(data));
            const result = editing ? await updateProduct({ id: productId, product: form }) : await createProduct(form);
            if (!result?.success) throw new Error(result?.message || "Could not save the product. Try again.");
            navigate(productsPath);
        });
    };

    if (editing && productError && !product._id) return <QueryError message={productError.response?.data?.message || "Could not load the product. Please try again."} onRetry={refetchProduct} />;
    if (categoriesLoading || vendorsLoading || (editing && !product._id)) return <PageLoading variant="form" />;
    const field = (id, label, props = {}) => <div className="min-w-0 space-y-1">
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        <Input id={id} value={product[id] ?? ""} onChange={handleField} {...props} />
    </div>;
    const select = (id, label, options, props = {}) => <div className="min-w-0 space-y-1">
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        <Select id={id} value={product[id]} onChange={value => change(id, value)} options={options} {...props} />
    </div>;
    const categories = (categoriesData?.categories ?? []).map(item => ({ value: item._id, label: item.name }));
    const vendors = (vendorsData?.vendors ?? []).map(item => ({ value: item._id, label: item.name }));

    return <div className="mx-auto max-w-6xl space-y-5">
        <header className="space-y-2">
            <Link className="inline-flex min-h-11 items-center font-semibold text-primary-dark" to={productsPath}>Back to products</Link>
            <h1 className="font-display text-3xl font-semibold">{editing ? "Edit product" : "Add product"}</h1>
            {editing && <p className="break-words text-gray-700">{currentProduct?.product?.name || product.name}</p>}
            <nav aria-label="Product sections" className="flex flex-wrap gap-3 text-sm font-semibold text-primary-dark">
                {productSections.map(([id, label]) => <a key={id} href={"#" + id}>{label}</a>)}
            </nav>
        </header>
        <form onSubmit={save} className="min-w-0 space-y-5">
            <fieldset disabled={Boolean(busy)} aria-busy={Boolean(busy)} className="min-w-0 space-y-5">
                <Section id="product-details" title="Product details">
                    <div className="grid gap-3 sm:grid-cols-2">
                        {field("name", "Product name", { required: true })}
                        {select("category", "Category", categories, { required: true, placeholder: "Choose category" })}
                        {select("vendor", "Vendor (optional)", [{ value: "", label: "No vendor" }, ...vendors])}
                        {select("requiresPrescription", "Prescription required", [{ value: "true", label: "Yes" }, { value: "false", label: "No" }], {
                            required: true, placeholder: "Choose requirement", onChange: value => change("requiresPrescription", value === "true"),
                        })}
                    </div>
                    <ProductAdditionalDetails product={product} onChange={change} busy={busy} detailVersion={detailVersion} />
                </Section>
                <Section id="pricing" title="Pricing">
                    {structured ? <PublishedVariantPricing variants={product.variants} invalidPrice={invalidPrice} onChange={updateVariant} />
                        : product.catalogMode !== "simple" && <ProductVariantsEditor variants={product.variants} isEditing={editing}
                            showImages={false} onAdd={addVariant} onChange={updateVariant}
                            onRemove={index => change("variants", product.variants.filter((_, at) => at !== index))} />}
                    <div className="grid gap-3 sm:grid-cols-2">
                        {!product.variants.length && field("price", "PKR price", { type: "number", min: "0", step: "0.01", required: true })}
                        {!product.variants.length && (product.sku || product.catalogMode === "simple") && field("sku", "SKU", { readOnly: true, className: "bg-gray-50" })}
                        {field("minPrice", "Minimum price (optional)", { type: "number", min: "0", step: "0.01" })}
                        {field("maxPrice", "Maximum price (optional)", { type: "number", min: "0", step: "0.01" })}
                    </div>
                </Section>
                <Section id="images" title="Images"><ProductImages product={product} onUpload={upload} onRemove={removeImage} onChange={change} onVariantChange={updateVariant} /></Section>
                <Section id="inventory" title="Inventory">
                    <div className="grid gap-3 sm:grid-cols-2">
                        {field("stock", "Current stock", { type: "number", min: "0", step: "1", readOnly: editing, required: true, className: editing ? "bg-gray-50" : undefined })}
                        {field("lowStock", "Low-stock alert at", { type: "number", min: "0", step: "1", required: true })}
                    </div>
                    {structured && <ul className="divide-y divide-gray-100 text-sm">{product.variants.map((variant, index) => <li key={variant._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0 break-words">{variantTitle(variant, index)} · {variant.stock} in stock</span>
                        <label className="flex min-w-0 items-center gap-2">Low-stock alert at
                            <Input className="max-w-24" type="number" min="0" step="1" value={variant.lowStock ?? ""}
                                aria-label={"Low-stock alert for " + variantTitle(variant, index)} onChange={event => updateVariant(index, "lowStock", event.target.value)} />
                        </label>
                    </li>)}</ul>}
                    {editing && <Link to={productsPath} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-dark underline">Adjust stock in All Products</Link>}
                </Section>
            </fieldset>
            <footer className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                {busy && <p role="status" className="text-sm text-gray-700">{busy}</p>}
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" loading={busy === "Saving changes…"} disabled={Boolean(busy)}>{editing ? "Save changes" : "Create product"}</Button>
                    <Button variant="outline" disabled={Boolean(busy)} onClick={() => navigate(productsPath)}>Cancel</Button>
                    {editing && <Button variant="ghost" className="h-auto min-h-11 whitespace-normal" disabled={Boolean(busy)} onClick={reloadProduct}>Reload saved product (discard unsaved edits)</Button>}
                </div>
            </footer>
        </form>
    </div>;
}
