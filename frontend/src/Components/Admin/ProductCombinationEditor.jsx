import { useState } from "react";
import Button from "../../UI/Button";
import { combinationKey, matchOptions, optionCombinations, parseOptions } from "../../utils/productCombinations";

export const catalogField = "mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary-dark";
const fields = { sku: "SKU", price: "PKR price" };

function VariantInputs({ row, change, error, index, desktop = false }) {
    return <>
        {Object.entries(fields).map(([key, label]) => {
            const input = <label className="block min-w-0 text-sm font-medium">
                <span className={desktop ? "sr-only" : ""}>{label} <span className="sr-only">for {row.optionValues.join(" / ")}</span></span>
                <input className={catalogField} inputMode={key === "price" ? "decimal" : undefined} value={row[key]} maxLength={key === "sku" ? 64 : 24}
                    onChange={event => change(index, key, event.target.value)} aria-invalid={error?.field === `variants.${index}.${key}` || undefined} />
                {error?.field === `variants.${index}.${key}` && <span className="text-sm text-red-700">{error.message}</span>}
            </label>;
            return desktop ? <td className="px-2 py-2" key={key}>{input}</td> : <div key={key}>{input}</div>;
        })}
        {desktop ? <td className="px-2 py-2"><Active row={row} change={change} index={index} /></td> : <Active row={row} change={change} index={index} />}
    </>;
}

function Active({ row, change, index }) {
    return <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={row.active} onChange={event => change(index, "active", event.target.checked)} /> Active</label>;
}

export default function ProductCombinationEditor({ value, update, error }) {
    const optionRows = value.optionInputs ?? (value.options.length
        ? value.options.map(option => ({ ...option, values: option.values.join(", ") }))
        : [{ name: "", values: "" }]);
    const setOptionRows = change => {
        setProposal(null);
        setOptionsError("");
        update({ optionInputs: change(optionRows) });
    };
    const [optionsError, setOptionsError] = useState("");
    const [proposal, setProposal] = useState(null);
    const [filter, setFilter] = useState("");
    const [page, setPage] = useState(1);
    const [commonPrice, setCommonPrice] = useState("");
    const [bulk, setBulk] = useState(new Set());
    const choices = optionCombinations(value.options).filter(row => row.join(" / ").toLowerCase().includes(filter.trim().toLowerCase()));
    const keyOf = row => combinationKey(value.options, row.optionValues);
    const chosen = new Set(value.variants.map(keyOf));
    const apply = ({ options, retained, previewed }) => {
        update({ options, variants: retained, ...(previewed ? { optionInputs: null } : {}) });
        setProposal(null); setBulk(new Set()); setPage(1);
    };
    const preview = () => {
        try {
            const options = parseOptions(optionRows);
            const result = { options, previewed: true, ...matchOptions(value.options, options, value.variants) };
            setOptionsError("");
            if (result.removed.length) setProposal({ options, previewed: true, removed: result.removed });
            else apply(result);
        } catch (error) { setOptionsError(error.message); }
    };
    const change = (index, key, next) => update({ variants: value.variants.map((row, at) => at === index ? { ...row, [key]: next } : row) });
    const toggle = (values, checked) => {
        const key = combinationKey(value.options, values);
        if (!checked) {
            const removed = value.variants.find(row => keyOf(row) === key);
            const retained = value.variants.filter(row => keyOf(row) !== key);
            if (removed?.sku || removed?.price || removed?.imageIds?.length) setProposal({ key, removed: [values.join(" / ")] });
            else update({ variants: retained });
        } else if (value.variants.length < 100) update({ variants: [...value.variants, { optionValues: values, sku: "", price: "", active: true, imageIds: [] }] });
    };
    const confirmChanges = () => {
        if (proposal.previewed) apply({ ...proposal, ...matchOptions(value.options, proposal.options, value.variants) });
        else apply({ options: value.options, retained: value.variants.filter(row => keyOf(row) !== proposal.key) });
    };
    const selectedForBulk = value.variants.filter(row => bulk.has(keyOf(row))).length;
    const selectBulk = (key, checked) => setBulk(previous => { const next = new Set(previous); if (checked) next.add(key); else next.delete(key); return next; });
    return <section className="space-y-5" aria-label="Variants and pricing">
        <div className="space-y-3">
            <p className="text-sm text-gray-600">Define up to three options, such as Pack size or Fragrance. Separate values with commas.</p>
            {optionRows.map((row, index) => <div key={index} className="grid min-w-0 gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                <label className="text-sm font-medium">Option name <span className="sr-only">{index + 1}</span><input className={catalogField} value={row.name} maxLength={40} placeholder="Pack size" onChange={event => setOptionRows(rows => rows.map((item, at) => at === index ? { ...item, name: event.target.value } : item))} /></label>
                <label className="text-sm font-medium">Values <span className="sr-only">for option {index + 1}</span><input className={catalogField} value={row.values} maxLength={600} placeholder="200 ml, 400 ml" onChange={event => setOptionRows(rows => rows.map((item, at) => at === index ? { ...item, values: event.target.value } : item))} /></label>
                {optionRows.length > 1 && <Button variant="ghost" onClick={() => setOptionRows(rows => rows.filter((_, at) => at !== index))}>Remove option {index + 1}</Button>}
            </div>)}
            <div className="flex flex-wrap gap-2">
                {optionRows.length < 3 && <Button variant="outline" onClick={() => setOptionRows(rows => [...rows, { name: "", values: "" }])}>Add option</Button>}
                <Button onClick={preview}>Preview combinations</Button>
            </div>
            {optionsError && <p role="alert" className="text-sm text-red-700">{optionsError}</p>}
            {value.optionInputs && <p className="text-sm text-amber-800">Preview option changes to apply them to the combinations.</p>}
            {proposal && <div role="group" aria-label="Confirm variant changes" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
                <p>These combinations and their entered details will be removed from this draft.</p>
                <ul className="list-disc pl-5">{proposal.removed.map(name => <li key={name}>{name}</li>)}</ul>
                <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setProposal(null)}>Keep variants</Button><Button onClick={confirmChanges}>Confirm changes</Button></div>
            </div>}
        </div>
        {value.options.length > 0 && <div className="space-y-3 border-t border-gray-200 pt-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
                <p className="text-sm font-semibold" aria-live="polite">{value.variants.length} selected · {choices.length} matching combinations</p>
                <label className="text-sm">Filter combinations<input className={catalogField} value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }} /></label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {choices.slice((page - 1) * 18, page * 18).map(values => {
                    const key = combinationKey(value.options, values);
                    const checked = chosen.has(key);
                    return <label key={key} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm">
                        <input type="checkbox" checked={checked} disabled={Boolean(proposal) || !checked && value.variants.length >= 100} onChange={event => toggle(values, event.target.checked)} /><span className="break-words">{values.join(" / ")}</span>
                    </label>;
                })}
            </div>
            {choices.length > 18 && <div className="flex gap-2"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="outline" disabled={page * 18 >= choices.length} onClick={() => setPage(page + 1)}>Next</Button></div>}
        </div>}
        {value.variants.length > 0 && <div className="space-y-3 border-t border-gray-200 pt-4">
            <div className="flex flex-wrap items-end gap-2">
                <Button variant="outline" onClick={() => setBulk(new Set(value.variants.map(keyOf)))}>Select all rows</Button>
                <label className="text-sm font-medium">Common price (PKR)<input className={catalogField} inputMode="decimal" value={commonPrice} onChange={event => setCommonPrice(event.target.value)} /></label>
                <Button variant="outline" disabled={!selectedForBulk || !/^\d+(?:\.\d{1,2})?$/.test(commonPrice.trim())} onClick={() => update({ variants: value.variants.map(row => bulk.has(keyOf(row)) ? { ...row, price: commonPrice } : row) })}>Apply to {selectedForBulk} rows</Button>
            </div>
            <div className="hidden overflow-x-auto md:block" role="region" aria-label="Selected variants" tabIndex={0}>
                <table className="w-full border-collapse text-left text-sm"><thead><tr className="bg-gray-50"><th className="p-2">Variant</th><th className="p-2">SKU</th><th className="p-2">PKR price</th><th className="p-2">Status</th></tr></thead>
                    <tbody>{value.variants.map((row, index) => <tr className="border-b border-gray-100" key={keyOf(row)}><th scope="row" className="p-2 font-medium"><label className="inline-flex items-center gap-2"><input type="checkbox" aria-label={`Bulk edit ${row.optionValues.join(" / ")}`} checked={bulk.has(keyOf(row))} onChange={event => selectBulk(keyOf(row), event.target.checked)} />{row.optionValues.join(" / ")}</label></th><VariantInputs desktop row={row} index={index} change={change} error={error} /></tr>)}</tbody>
                </table>
            </div>
            <div className="space-y-2 md:hidden">{value.variants.map((row, index) => <details key={keyOf(row)} className="rounded-xl border border-gray-200">
                <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold">{row.optionValues.join(" / ")}{row.sku ? ` · ${row.sku}` : ""}</summary>
                <div className="space-y-2 px-3 pb-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bulk.has(keyOf(row))} onChange={event => selectBulk(keyOf(row), event.target.checked)} /> Select for bulk pricing</label><VariantInputs row={row} index={index} change={change} error={error} /></div>
            </details>)}</div>
        </div>}
    </section>;
}
