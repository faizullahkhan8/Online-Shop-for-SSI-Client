import { useId, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { categoryOptions } from "../utils/catalogFilters";

const searchInputClass = "w-full min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus-visible:outline-2 focus-visible:outline-primary-dark";
const toggleClass = "grid size-11 shrink-0 place-items-center rounded-lg text-gray-600 hover:bg-primary-pale focus-visible:outline-2 focus-visible:outline-primary-dark";

function categoryTree(options) {
    const roots = [];
    const path = [];
    for (const option of options) {
        const node = { ...option, children: [] };
        const siblings = option.depth ? path[option.depth - 1].children : roots;
        siblings.push(node);
        path[option.depth] = node;
    }
    return roots;
}

function CategoryCheckbox({ option, selected, onChange }) {
    return <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-gray-700 hover:bg-primary-pale/50">
        <input type="checkbox" checked={selected.has(option.value)} onChange={event => onChange(option.value, event.target.checked)}
            className="h-4 w-4 shrink-0 accent-primary-dark" />
        <span className="min-w-0 flex-1 break-words">{option.label}</span>
        <span aria-hidden="true" className="shrink-0 text-xs tabular-nums text-gray-500">{option.count ?? 0}</span>
    </label>;
}

function CategoryBranch({ node, id, expanded, toggle, ...selection }) {
    const nested = node.children.length > 0;
    const open = expanded.has(node.value);
    const childId = id + "-" + node.value;
    return <li className="min-w-0">
        <div className="flex items-center">
            <CategoryCheckbox option={node} {...selection} />
            {nested && <button type="button" aria-label={node.label + " subcategories"} aria-expanded={open} aria-controls={childId}
                onClick={() => toggle(node.value)} className={toggleClass}>
                {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            </button>}
        </div>
        {nested && <ul id={childId} hidden={!open} className="ml-2 border-l border-gray-200 pl-1">
            {open && node.children.map(child => <CategoryBranch key={child.value} node={child} id={id} expanded={expanded}
                toggle={toggle} {...selection} />)}
        </ul>}
    </li>;
}

export default function CatalogCategoryFilter({ options = [], selected, onChange }) {
    const id = useId();
    const [expanded, setExpanded] = useState(() => new Set());
    const [search, setSearch] = useState("");
    const term = search.trim().toLocaleLowerCase();
    const selectedSet = new Set(selected);
    const update = (value, checked) => onChange(checked ? [...selected, value] : selected.filter(item => item !== value));
    const toggle = value => setExpanded(previous => {
        const next = new Set(previous);
        if (next.has(value)) next.delete(value);
        else next.add(value);
        return next;
    });
    const choices = categoryOptions(options);
    const known = new Set(choices.map(option => option.value));
    for (const value of selected) if (!known.has(value)) choices.push({ value, label: value, depth: 0, count: 0 });
    const matches = term ? choices.filter(option => option.label.toLocaleLowerCase().includes(term)) : [];
    const branches = term ? [] : categoryTree(choices);

    return <fieldset className="min-w-0 border-b border-gray-200 pb-5">
        <legend className="mb-3 text-sm font-semibold text-gray-900">Categories</legend>
        {choices.length > 8 && <input type="search" aria-label="Find categories" placeholder="Find categories" value={search}
            onChange={event => setSearch(event.target.value)} className={searchInputClass + " mb-2"} />}
        {term ? <ul aria-label="Matching categories">
            {matches.map(option => <li key={option.value}><CategoryCheckbox option={option} selected={selectedSet} onChange={update} /></li>)}
        </ul> : <ul aria-label="Category filters">
            {branches.map(node => <CategoryBranch key={node.value} node={node} id={id} expanded={expanded} toggle={toggle}
                selected={selectedSet} onChange={update} />)}
        </ul>}
        {!(term ? matches.length : branches.length) && <p className="py-3 text-sm text-gray-600">No matching categories.</p>}
    </fieldset>;
}
