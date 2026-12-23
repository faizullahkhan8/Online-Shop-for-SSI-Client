import Button from "../../UI/Button";
import { getImageUrl } from "../../utils/imageHelper";

export default function ProductDraftImages({ value, update, uploaded, pending, upload, retry, removePending, busy, error }) {
    const gallery = value.imageIds.map(id => uploaded.find(entry => entry.assetId === id)).filter(Boolean);
    const available = uploaded.filter(entry => !value.imageIds.includes(entry.assetId));
    const move = (index, direction) => {
        const imageIds = [...value.imageIds];
        [imageIds[index], imageIds[index + direction]] = [imageIds[index + direction], imageIds[index]];
        update({ imageIds });
    };
    const remove = id => {
        const imageIds = value.imageIds.filter(item => item !== id);
        update({ imageIds, coverId: value.coverId === id ? imageIds[0] ?? "" : value.coverId,
            variants: value.variants.map(row => ({ ...row, imageIds: row.imageIds.filter(item => item !== id) })) });
    };
    const changeAssignment = (index, imageIds) => update({ variants: value.variants.map((row, at) => at === index ? { ...row, imageIds } : row) });
    const restore = id => update({ imageIds: [...value.imageIds, id], coverId: value.coverId || id });
    return <div className="space-y-5">
        <label className="block text-sm font-medium">Upload product images
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy || gallery.length >= 5} className="mt-2 block w-full max-w-full text-sm file:mr-2 file:rounded-lg file:border-0 file:bg-primary-pale file:px-3 file:py-2 file:font-semibold file:text-primary-dark"
                onChange={event => { const files = Array.from(event.target.files || []); event.target.value = ""; if (files.length) upload(files); }} />
        </label>
        <p className="text-sm text-gray-600">Up to five JPG, PNG or WebP images, 5 MB each. Choose one cover for the storefront.</p>
        {pending.map(entry => <div key={entry.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-3 text-sm">
            <span className="min-w-0 break-all font-medium">{entry.file.name}</span><span className={entry.error ? "text-red-700" : "text-gray-600"}>{entry.error || "Uploading…"}</span>
            {entry.error && <><Button size="sm" variant="outline" disabled={busy} onClick={() => retry(entry)}>Retry</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => removePending(entry.id)}>Remove</Button></>}
        </div>)}
        {gallery.length > 0 && <ul aria-label="Product gallery" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {gallery.map(({ assetId, image }, index) => <li key={assetId} className="min-w-0 rounded-xl border border-gray-200 p-3">
                <img className="aspect-square w-full rounded-lg bg-gray-50 object-contain" src={getImageUrl(image.url)} alt={`Gallery image ${index + 1}`} />
                <p className="my-2 text-sm font-semibold">Image {index + 1}{value.coverId === assetId ? " · Cover" : ""}</p>
                <div className="flex flex-wrap gap-1">
                    {value.coverId !== assetId && <Button size="sm" variant="outline" onClick={() => update({ coverId: assetId })}>Set cover</Button>}
                    <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => move(index, -1)}>Move earlier</Button>
                    <Button size="sm" variant="ghost" disabled={index === gallery.length - 1} onClick={() => move(index, 1)}>Move later</Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(assetId)}>Remove</Button>
                </div>
            </li>)}
        </ul>}
        {available.length > 0 && <details className="rounded-xl border border-gray-200 p-3">
            <summary className="cursor-pointer font-medium">Previously uploaded images</summary>
            <div className="mt-3 flex flex-wrap gap-3">{available.map(({ assetId, image }, index) => <div className="space-y-1" key={assetId}>
                <img src={getImageUrl(image.url)} className="size-16 rounded-lg object-contain" alt={`Available upload ${index + 1}`} />
                <Button size="sm" variant="outline" disabled={gallery.length >= 5} onClick={() => restore(assetId)}>Add to gallery</Button>
            </div>)}</div>
        </details>}
        {value.mode === "variants" && gallery.length > 0 && value.variants.map((row, index) => {
            const taken = new Set(value.variants.flatMap((other, at) => at === index ? [] : other.imageIds));
            const candidates = gallery.filter(item => !taken.has(item.assetId));
            const name = row.optionValues.join(" / ");
            return <details key={JSON.stringify(row.optionValues)} className="rounded-xl border border-gray-200 p-3" open={error.field === `variants.${index}.images` || undefined}>
                <summary className="min-h-11 cursor-pointer py-2 font-medium">{name} · {row.imageIds.length} assigned</summary>
                {error.field === `variants.${index}.images` && <p className="mb-2 text-sm text-red-700">{error.message}</p>}
                {candidates.length === 0 ? <p className="text-sm text-gray-600">All gallery images are assigned to other variants.</p> :
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{candidates.map(({ assetId, image }) => {
                        const imageNumber = value.imageIds.indexOf(assetId) + 1;
                        const checked = row.imageIds.includes(assetId);
                        const main = row.imageIds[0] === assetId;
                        return <div key={assetId} className="min-w-0 space-y-1 rounded-lg border border-gray-200 p-2">
                            <label className="relative block cursor-pointer text-sm">
                                <input type="checkbox" className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0" checked={checked}
                                    onChange={event => changeAssignment(index, event.target.checked ? [...row.imageIds, assetId] : row.imageIds.filter(id => id !== assetId))} />
                                <img src={getImageUrl(image.url)} alt="" className="aspect-square w-full rounded-lg border-2 border-gray-200 object-contain peer-checked:border-primary-dark peer-focus-visible:outline-2 peer-focus-visible:outline-primary-dark" />
                                <span>Image {imageNumber}<span className="sr-only"> for {name}</span>{main && " · Main"}</span>
                            </label>
                            {checked && !main && <Button size="sm" variant="ghost" onClick={() => changeAssignment(index, [assetId, ...row.imageIds.filter(id => id !== assetId)])}>Set as Main</Button>}
                        </div>;
                    })}</div>}
            </details>;
        })}
    </div>;
}
