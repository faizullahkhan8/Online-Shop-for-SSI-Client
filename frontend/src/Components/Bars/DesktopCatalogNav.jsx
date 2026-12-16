import { ChevronDown, ChevronLeft, ChevronRight, Layers, LayoutGrid } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { buildCategoryDirectory } from "../../utils/categoryDirectory.js";
import { categoryPath, requiresCategoryRedirect } from "../../utils/categoryPath.js";

const directory = "/categories";
const directoryKey = "all-categories";
const collectionsKey = "collections";
const columnWidth = 248;
const empty = [];
const rowClass = "flex flex-nowrap items-stretch gap-1";
const shortcutClass = "flex shrink-0 items-center whitespace-nowrap pl-2 pr-1 text-xs font-bold lg:pl-3";
const arrowClass = "grid w-7 shrink-0 place-items-center";
const directoryClass = "flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-primary bg-primary-pale px-3 text-xs font-bold text-primary-dark";
const focusClass = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-dark";
const rowLink = "block min-w-0 flex-1 rounded-lg px-3 py-2 text-sm font-semibold text-gray-700 [overflow-wrap:anywhere] hover:bg-primary-pale hover:text-primary-dark " + focusClass;
const keyOf = item => item._id || item.link;
const isDirectory = item => item.link === directory || item.link === directory + "/";

function fromDirectory(category) {
    return { _id: category._id, title: category.name, link: categoryPath(category), children: category.children.map(fromDirectory) };
}

function DirectoryLabel({ expanded }) {
    return <>
        <LayoutGrid size={15} aria-hidden="true" />
        All Categories
        <ChevronDown size={14} aria-hidden="true" className={expanded ? "rotate-180" : ""} />
    </>;
}

function CollectionsLabel({ expanded }) {
    return <>
        <Layers size={15} aria-hidden="true" />
        Collections
        <ChevronDown size={14} aria-hidden="true" className={expanded ? "rotate-180" : ""} />
    </>;
}

function useShortcutLayout(nav, measure, items, hasCollections) {
    const [layout, setLayout] = useState({ width: 0, count: 0, items: [], directory: null, collections: null });

    useLayoutEffect(() => {
        const row = measure.current;
        const shell = nav.current;
        const update = () => {
            const width = shell.getBoundingClientRect().width;
            const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
            const widths = Array.from(row.children, child => child.getBoundingClientRect().width);
            const directoryWidth = widths.pop() || 0;
            const collectionsWidth = hasCollections ? widths.pop() || 0 : 0;
            const reservedWidth = directoryWidth + (hasCollections ? collectionsWidth + gap : 0);
            const fitting = [];
            let right = 0;
            for (const itemWidth of widths) {
                const left = fitting.length ? right + gap : 0;
                if (left + itemWidth + gap + reservedWidth > width) break;
                right = left + itemWidth;
                fitting.push({ left, right });
            }
            const left = fitting.length ? right + gap : 0;
            const collections = hasCollections ? { left, right: left + collectionsWidth } : null;
            const directoryLeft = collections ? collections.right + gap : left;
            setLayout({
                width, count: fitting.length, items: fitting, collections,
                directory: { left: directoryLeft, right: directoryLeft + directoryWidth },
            });
        };
        update();
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
        observer?.observe(shell);
        for (const child of row.children) observer?.observe(child);
        window.addEventListener("resize", update);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [items, measure, nav, hasCollections]);

    return layout;
}

function buildLevels(items, path) {
    const levels = [{ items, parent: null }];
    for (const key of path) {
        const parent = levels.at(-1).items.find(item => keyOf(item) === key);
        if (!parent?.children?.length) break;
        levels.push({ items: parent.children, parent });
    }
    return levels;
}

function CategoryColumn({ level, depth, width, selected, directoryLink, collectionLinks, folded, childOnLeft, onBranch, onHover, onHoverEnd, onBack, close }) {
    const Arrow = childOnLeft ? ChevronLeft : ChevronRight;
    return (
        <section data-catalog-level={depth} aria-label={level.parent?.title || (directoryLink ? "All categories" : collectionLinks ? "Collections" : "Subcategories")}
            style={{ width }} className="min-w-0 shrink-0 overflow-y-auto overscroll-contain border-gray-100 p-2 [&+section]:border-s">
            {directoryLink && <Link to={directory} onClick={close} className={rowLink + " mb-1 text-primary-dark"}>
                View all categories
            </Link>}
            {folded && <button type="button" onClick={onBack}
                className={"mb-1 flex w-full items-center gap-2 text-left " + rowLink}>
                <ChevronLeft size={15} aria-hidden="true" />
                Back
            </button>}
            {level.parent && <Link to={level.parent.link} reloadDocument={requiresCategoryRedirect(level.parent.link)} onClick={close}
                className={rowLink + " mb-1 text-primary-dark"}>
                Shop all {level.parent.title}
            </Link>}
            <ul className="space-y-0.5">
                {level.items.map(item => {
                    const key = keyOf(item);
                    const branch = Boolean(item.children?.length);
                    return (
                        <li key={key} onPointerMove={event => onHover(event, depth, item)} onPointerLeave={onHoverEnd}
                            className={"flex min-w-0 items-stretch rounded-lg " + (selected === key ? "bg-primary-pale" : "")}>
                            <Link to={item.link} reloadDocument={requiresCategoryRedirect(item.link)} onClick={close} className={rowLink}>{item.title}</Link>
                            {branch && <button type="button" data-catalog-branch={key} aria-label={"Browse " + item.title + " subcategories"}
                                aria-expanded={selected === key} onClick={event => onBranch(depth, item, event.detail === 0)}
                                className={"grid min-h-10 w-10 shrink-0 place-items-center rounded-lg text-primary-dark hover:bg-primary/10 " + focusClass}>
                                <Arrow size={16} aria-hidden="true" />
                            </button>}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

export default function DesktopCatalogNav({ menus = empty, categories = empty, collections = empty }) {
    const location = useLocation();
    const panelId = useId();
    const nav = useRef(null);
    const measure = useRef(null);
    const panel = useRef(null);
    const trigger = useRef(null);
    const closeTimer = useRef(null);
    const branchTimer = useRef(null);
    const [open, setOpen] = useState(null);
    const items = useMemo(() => menus.filter(item => !isDirectory(item)), [menus]);
    const hasCollections = collections.length > 0;
    const layout = useShortcutLayout(nav, measure, items, hasCollections);
    const shortcuts = items.slice(0, layout.count);
    const overflow = items.slice(layout.count);
    const categoryRoots = useMemo(() => {
        const roots = items.filter(item => item.type === "CATEGORY");
        return roots.length ? roots : buildCategoryDirectory(categories).map(fromDirectory);
    }, [items, categories]);
    const shortcutIndex = shortcuts.findIndex(item => keyOf(item) === open?.key);
    const canOpen = open?.key === directoryKey || (hasCollections && open?.key === collectionsKey) || shortcutIndex >= 0;
    const active = open?.route === location.key && canOpen ? open : null;
    const allOpen = active?.key === directoryKey;
    const collectionsOpen = active?.key === collectionsKey;
    const roots = collectionsOpen ? collections : allOpen
        ? (overflow.length ? overflow : categoryRoots)
        : shortcuts[shortcutIndex]?.children || empty;
    const levels = buildLevels(roots, active?.path || empty);
    const depth = levels.length - 1;
    const anchor = collectionsOpen ? layout.collections : allOpen ? layout.directory : layout.items[shortcutIndex];
    const growLeft = anchor && anchor.right > layout.width - anchor.left;
    const baseWidth = Math.min(layout.width, columnWidth);
    const right = Math.max(baseWidth, Math.min(anchor?.right || 0, layout.width));
    const left = Math.max(0, Math.min(anchor?.left || 0, layout.width - baseWidth));
    const capacity = Math.max(1, Math.floor((growLeft ? right : layout.width - left) / columnWidth));
    const folded = levels.length > capacity;
    const shown = folded ? [...levels.slice(0, capacity - 1), levels.at(-1)] : levels;

    const close = useCallback(() => {
        clearTimeout(closeTimer.current);
        clearTimeout(branchTimer.current);
        setOpen(null);
    }, []);

    const openMenu = (key, control, pinned = false, focus = false) => {
        clearTimeout(closeTimer.current);
        clearTimeout(branchTimer.current);
        trigger.current = control;
        setOpen({ key, route: location.key, path: [], pinned, focus: focus ? { depth: 0 } : null });
    };
    const hoverMenu = (event, key) => {
        if (event.pointerType !== "mouse" || panel.current?.contains(document.activeElement)) return;
        clearTimeout(closeTimer.current);
        if (key === active?.key) return;
        if (key) openMenu(key, event.currentTarget.querySelector("button"));
        else close();
    };
    const toggle = (event, key) => {
        if (active?.key === key && active.pinned) close();
        else openMenu(key, event.currentTarget, true, event.detail === 0);
    };

    const setBranch = (level, item, focus = false) => {
        const selected = item.children?.length ? keyOf(item) : null;
        setOpen(current => {
            if (!current || (selected && current.path[level] === selected && !focus)) return current;
            if (!selected && current.path.length === level) return current;
            const path = current.path.slice(0, level);
            if (selected) path.push(selected);
            return { ...current, path, focus: focus ? { depth: path.length } : null };
        });
    };
    const hoverBranch = (event, level, item) => {
        if (event.pointerType !== "mouse") return;
        clearTimeout(branchTimer.current);
        if (item.children?.length ? active?.path[level] === keyOf(item) : depth <= level) return;
        branchTimer.current = setTimeout(() => setBranch(level, item), 90);
    };
    const back = useCallback((level, key, restoreFocus = true) => {
        clearTimeout(branchTimer.current);
        setOpen(current => current && {
            ...current,
            path: current.path.slice(0, level - 1),
            focus: restoreFocus ? { depth: level - 1, key } : null,
        });
    }, []);

    useEffect(() => () => {
        clearTimeout(closeTimer.current);
        clearTimeout(branchTimer.current);
    }, []);
    useLayoutEffect(() => {
        if (!active?.focus) return;
        const column = panel.current?.querySelector(`[data-catalog-level="${active.focus.depth}"]`);
        const previous = Array.from(column?.querySelectorAll("[data-catalog-branch]") || [])
            .find(button => button.dataset.catalogBranch === active.focus.key);
        (previous || column?.querySelector("a, button"))?.focus();
    }, [active]);
    const deepestKey = levels.at(-1).parent && keyOf(levels.at(-1).parent);
    useEffect(() => {
        if (!active) return;
        const dismiss = event => { if (!nav.current?.contains(event.target)) close(); };
        const escape = event => {
            if (event.key !== "Escape") return;
            if (depth > 0) {
                event.preventDefault();
                back(depth, deepestKey, nav.current?.contains(document.activeElement));
                return;
            }
            if (nav.current?.contains(document.activeElement)) {
                event.preventDefault();
                trigger.current?.focus();
            }
            close();
        };
        document.addEventListener("pointerdown", dismiss);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", dismiss);
            document.removeEventListener("keydown", escape);
        };
    }, [active, back, close, deepestKey, depth]);

    return (
        <div className="relative z-40 hidden border-t border-gray-100 bg-white md:block">
            <div className="site-shell">
                <nav ref={nav} aria-label="Shop navigation" className="relative"
                    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
                    onPointerLeave={event => {
                        if (event.pointerType !== "mouse") return;
                        clearTimeout(closeTimer.current);
                        clearTimeout(branchTimer.current);
                        closeTimer.current = setTimeout(() => { if (!panel.current?.contains(document.activeElement)) close(); }, 140);
                    }}>
                    <div className="pointer-events-none invisible absolute size-0 overflow-hidden" aria-hidden="true">
                        <div ref={measure} className={rowClass + " w-max"}>
                            {items.map(item => <div key={keyOf(item)} className="flex shrink-0">
                                <span className={shortcutClass}>{item.title}</span>
                                {item.children?.length > 0 && <span className={arrowClass} />}
                            </div>)}
                            {hasCollections && <span className={directoryClass}><CollectionsLabel /></span>}
                            <span className={directoryClass}><DirectoryLabel /></span>
                        </div>
                    </div>
                    <ul className={rowClass}>
                        {shortcuts.map(item => {
                            const key = keyOf(item);
                            const hasChildren = Boolean(item.children?.length);
                            const expanded = active?.key === key;
                            const current = location.pathname + location.search === item.link;
                            return (
                                <li key={key} className="shrink-0" onPointerEnter={event => hoverMenu(event, hasChildren ? key : null)}>
                                    <div className={"flex min-h-11 items-stretch border-b-2 " + (current || expanded ? "border-primary text-primary-dark" : "border-transparent text-gray-700")}>
                                        <Link to={item.link} reloadDocument={requiresCategoryRedirect(item.link)}
                                            aria-current={current ? "page" : undefined} onClick={close}
                                            className={shortcutClass + " hover:text-primary-dark " + focusClass}>{item.title}</Link>
                                        {hasChildren && <button type="button" aria-expanded={expanded}
                                            aria-controls={expanded ? panelId : undefined} onClick={event => toggle(event, key)}
                                            aria-label={"Browse " + item.title + " subcategories"}
                                            className={arrowClass + " text-primary-dark hover:bg-primary-pale " + focusClass}>
                                            <ChevronDown size={13} aria-hidden="true" className={expanded ? "rotate-180" : ""} />
                                        </button>}
                                    </div>
                                </li>
                            );
                        })}
                        {hasCollections && (
                            <li className="shrink-0" onPointerEnter={event => hoverMenu(event, collectionsKey)}>
                                <button type="button" aria-expanded={collectionsOpen} aria-controls={collectionsOpen ? panelId : undefined}
                                    onClick={event => toggle(event, collectionsKey)}
                                    className={directoryClass + " hover:bg-primary/15 " + focusClass}>
                                    <CollectionsLabel expanded={collectionsOpen} />
                                </button>
                            </li>
                        )}
                        <li className="shrink-0" onPointerEnter={event => hoverMenu(event, directoryKey)}>
                            <button type="button" aria-expanded={allOpen} aria-controls={allOpen ? panelId : undefined}
                                onClick={event => toggle(event, directoryKey)}
                                className={directoryClass + " hover:bg-primary/15 " + focusClass}>
                                <DirectoryLabel expanded={allOpen} />
                            </button>
                        </li>
                    </ul>
                    {active && (
                        <div ref={panel} id={panelId} key={active.key}
                            onPointerEnter={() => clearTimeout(closeTimer.current)}
                            style={{ width: baseWidth * shown.length, left: growLeft ? right - baseWidth * shown.length : left }}
                            className={"absolute top-full z-50 flex max-h-[min(65dvh,30rem)] overflow-hidden rounded-b-xl bg-white shadow-xl " + (growLeft ? "flex-row-reverse [&>section+section]:border-s-0 [&>section+section]:border-e" : "")}>
                            {shown.map((level, index) => {
                                const levelDepth = folded && index === shown.length - 1 ? depth : index;
                                return <CategoryColumn key={level.parent ? keyOf(level.parent) : "root"} level={level} depth={levelDepth} width={baseWidth}
                                    selected={active.path[levelDepth]} directoryLink={allOpen && levelDepth === 0} collectionLinks={collectionsOpen}
                                    folded={folded && levelDepth === depth} childOnLeft={growLeft} close={close}
                                    onBack={() => back(depth, deepestKey)} onBranch={(step, item, keyboard) => {
                                        clearTimeout(branchTimer.current);
                                        setBranch(step, item, keyboard || step + 1 >= capacity);
                                    }} onHover={hoverBranch} onHoverEnd={() => clearTimeout(branchTimer.current)} />;
                            })}
                        </div>
                    )}
                </nav>
            </div>
        </div>
    );
}
