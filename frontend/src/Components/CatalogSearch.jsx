import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useDebouncedSearch } from "../hooks/useCatalogSearch";

export default function CatalogSearch({ value, onSearch, label = "Search by product name, brand or SKU", placeholder = "Search by name, brand or SKU" }) {
    const [draft, setDraft] = useState({ applied: value, text: value });
    const [composing, setComposing] = useState(false);
    const input = useRef(null);
    if (draft.applied !== value) setDraft({ applied: value, text: value });
    const term = draft.applied === value ? draft.text : value;
    useDebouncedSearch(term, value, onSearch, !composing);

    const change = text => {
        setDraft({ applied: value, text });
        if (!text && value && !composing) onSearch("");
    };

    return <form role="search" onSubmit={event => {
        event.preventDefault();
        if (!composing && term.trim() !== value) onSearch(term.trim());
    }} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-gray-300 bg-white pl-3.5 focus-within:border-primary-dark focus-within:ring-1 focus-within:ring-primary-dark">
        <Search size={18} aria-hidden="true" className="shrink-0 text-gray-500" />
        <label className="min-w-0 flex-1">
            <span className="sr-only">{label}</span>
            <input ref={input} type="search" maxLength={250} value={term} placeholder={placeholder}
                onChange={event => change(event.target.value)} onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
                className="min-h-12 w-full min-w-0 bg-transparent py-2 text-sm text-gray-900 outline-none placeholder:text-gray-500 [&::-webkit-search-cancel-button]:hidden" />
        </label>
        {term && <button type="button" aria-label="Clear search" onClick={() => { change(""); input.current?.focus(); }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-primary-dark">
            <X size={16} aria-hidden="true" />
        </button>}
        <button type="submit" className="m-1 min-h-11 rounded-lg bg-primary-dark px-3 text-sm font-semibold text-white transition-colors hover:bg-primary">Search</button>
    </form>;
}
