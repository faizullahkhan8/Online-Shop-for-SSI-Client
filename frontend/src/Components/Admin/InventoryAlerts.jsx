import { useId, useState } from "react";
import { AlertTriangle, ArrowRight, ChevronDown, ChevronUp, CircleCheck, Package, PackageX } from "lucide-react";
import { Link } from "react-router-dom";
import { getSizedImage, handleImageError } from "../../utils/imageHelper";

const pageSize = 5;
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark";
const stockGroups = [
    {
        key: "outOfStock", label: "Out of stock", icon: <PackageX size={17} aria-hidden="true" />,
        empty: "No products are out of stock.",
        iconStyle: "bg-red-100 text-red-800",
        selectedStyle: "border-red-300 bg-red-50",
        quantityStyle: "bg-red-50 text-red-800",
    },
    {
        key: "lowStock", label: "Low stock", icon: <AlertTriangle size={17} aria-hidden="true" />,
        empty: "No products are running low.",
        iconStyle: "bg-amber-100 text-amber-900",
        selectedStyle: "border-amber-300 bg-amber-50",
        quantityStyle: "bg-amber-50 text-amber-900",
    },
];

function StockRow({ item, group }) {
    const quantity = group.key === "outOfStock" ? 0 : item.stock;
    return (
        <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-3 sm:px-4">
            <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-3">
                <img
                    {...getSizedImage(item.image, "product", [48, 96], "40px")}
                    alt=""
                    width={40}
                    height={40}
                    loading="lazy"
                    onError={event => handleImageError(event, "product")}
                    className="size-10 shrink-0 rounded-lg border border-gray-100 bg-white object-contain p-1"
                />
                <span className="min-w-0 font-medium text-gray-900 [overflow-wrap:anywhere]">{item.name}</span>
            </div>
            <span className={`rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums ${group.quantityStyle}`}>
                {quantity} {quantity === 1 ? "unit left" : "units left"}
            </span>
        </li>
    );
}

export default function InventoryAlerts({ inventory }) {
    const id = useId();
    const [selection, setSelection] = useState(null);
    const [visibleCount, setVisibleCount] = useState(pageSize);
    if (!inventory) return null;

    const groups = stockGroups.map(group => {
        const items = inventory[group.key] ?? [];
        return { ...group, items, count: inventory[group.key + "Count"] ?? items.length };
    });
    const hasAlerts = groups.some(group => group.count > 0);
    const active = groups.find(group => group.key === selection) ?? groups.find(group => group.count > 0) ?? groups[0];
    const rows = active.key === "lowStock"
        ? [...active.items].sort((first, second) => first.stock - second.stock)
        : active.items;
    const remaining = rows.length - visibleCount;

    return (
        <section aria-labelledby={id} className="min-w-0 rounded-2xl border border-gray-200 bg-white shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-pale text-primary-dark">
                        <Package size={19} aria-hidden="true" />
                    </span>
                    <h2 id={id} className="text-lg font-semibold text-gray-900">Inventory alerts</h2>
                </div>
                <Link to="/admin-dashboard/products" className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-primary-dark hover:bg-primary-pale active:bg-primary-light motion-safe:transition-colors ${focusStyle}`}>
                    Manage inventory <ArrowRight size={16} aria-hidden="true" />
                </Link>
            </header>

            <div className="space-y-4 p-4 sm:p-6">
                {hasAlerts ? (
                    <>
                        <div role="group" aria-label="Filter inventory alerts" className="grid gap-2 sm:grid-cols-2">
                            {groups.map(({ key, label, count, icon, iconStyle, selectedStyle }) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={active.key === key}
                                    aria-controls={`${id}-results`}
                                    onClick={() => {
                                        setSelection(key);
                                        setVisibleCount(pageSize);
                                    }}
                                    className={`flex min-h-14 min-w-0 cursor-pointer flex-wrap items-center gap-3 rounded-xl border p-3 text-left text-sm font-semibold text-gray-900 active:bg-gray-100 motion-safe:transition-colors ${focusStyle} ${active.key === key ? selectedStyle : "border-gray-200 bg-white hover:bg-gray-50"}`}
                                >
                                    <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${iconStyle}`}>
                                        {icon}
                                    </span>
                                    <span className="min-w-0 flex-1">{label}</span>
                                    <span className="text-lg font-semibold tabular-nums">{count}</span>
                                </button>
                            ))}
                        </div>

                        <div id={`${id}-results`} className="space-y-3">
                            <p role="status" className="sr-only">
                                {active.label}. Showing {Math.min(visibleCount, rows.length)} of {active.count} products.
                            </p>
                            {rows.length > 0 ? (
                                <ul aria-label={`${active.label} products`} className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm">
                                    {rows.slice(0, visibleCount).map(item => <StockRow key={item._id} item={item} group={active} />)}
                                </ul>
                            ) : (
                                <p className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">{active.empty}</p>
                            )}
                            {rows.length > pageSize && (
                                <button
                                    type="button"
                                    onClick={() => setVisibleCount(count => remaining > 0 ? count + pageSize : pageSize)}
                                    className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-semibold text-primary-dark hover:bg-primary-pale active:bg-primary-light motion-safe:transition-colors ${focusStyle}`}
                                >
                                    {remaining > 0
                                        ? <>Show {Math.min(remaining, pageSize)} more <ChevronDown size={16} aria-hidden="true" /></>
                                        : <>Show fewer <ChevronUp size={16} aria-hidden="true" /></>}
                                </button>
                            )}
                        </div>
                    </>
                ) : (
                    <p className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm font-medium text-gray-800">
                        <CircleCheck size={18} className="shrink-0 text-primary-dark" aria-hidden="true" /> No stock alerts
                    </p>
                )}
            </div>
        </section>
    );
}
