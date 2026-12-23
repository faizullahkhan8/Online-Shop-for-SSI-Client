import { usePendingActions } from "../../hooks/usePendingActions";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { useState, useEffect, useCallback } from "react";
import {
    Zap,
    Calendar,
    ArrowUp,
    ArrowDown,
    Trash2,
    ToggleLeft,
    ToggleRight,
    Loader2,
    Plus,
    Percent,
    AlertCircle,
    FilePenLine,
} from "lucide-react";
import {
    useGetAllPromotions,
    useUpdatePromotion,
    useDeletePromotion,
} from "../../api/hooks/promotion.api";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";

const PromotionManager = () => {
    const navigate = useNavigate();
    const { data: promotionsData, loading: fetchLoading, error: queryError } = useGetAllPromotions();
    const { updatePromotion } = useUpdatePromotion();
    const { deletePromotion } = useDeletePromotion();
    const { pending, run, isLocked } = usePendingActions();
    const action = pending.promotions;

    const promotions = promotionsData?.promotions || [];

    const handleStatusToggle = async (promotion) => {
        const newStatus = promotion.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
        try {
            await run("promotions", { id: promotion._id, type: "status" }, () => updatePromotion(promotion._id, { status: newStatus }));
        } catch { /* The mutation reports the error. */ }
    };

    const handleDelete = async (id) => {
        if (!isLocked("promotions") && window.confirm("Are you sure you want to delete this promotion?")) {
            try {
                await run("promotions", { id, type: "delete" }, () => deletePromotion(id));
            } catch { /* The mutation reports the error. */ }
        }
    };

    const handleMove = async (index, direction) => {
        const newPromotions = [...promotions];
        const targetIndex = direction === "up" ? index - 1 : index + 1;

        if (targetIndex < 0 || targetIndex >= newPromotions.length) return;

        // Swap locally
        [newPromotions[index], newPromotions[targetIndex]] = [
            newPromotions[targetIndex],
            newPromotions[index],
        ];

        await run("promotions", { id: promotions[index]._id, type: direction }, () => Promise.allSettled([
            updatePromotion(newPromotions[index]._id, { order: index }),
            updatePromotion(newPromotions[targetIndex]._id, { order: targetIndex }),
        ]));
    };

    if (fetchLoading && promotions.length === 0) return <PageLoading variant="promotions" />;

    if (queryError) return <QueryError />;

    return (
        <div className="space-y-6">
            <p role="status" className="sr-only">{action && ({ status: "Updating promotion…", delete: "Deleting promotion…", up: "Moving promotion up…", down: "Moving promotion down…" }[action.type])}</p>
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border-2 border-transparent shadow-sm rounded-2xl p-6">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-primary rounded-lg flex items-center justify-center text-white">
                        <Zap size={24} />
                    </div>
                    <div>
                        <h1 className="text-3xl font-display text-gray-900">
                            Promotion Manager
                        </h1>
                        <span className="text-sm text-gray-500">
                            Manage your campaigns
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={() => navigate("/admin-dashboard/promotions/create")}
                        className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary-dark transition-colors"
                    >
                        <Plus size={16} />
                        New Campaign
                    </button>
                </div>
            </div>

            {/* Promotions List */}
            <div className="bg-white border-2 border-transparent shadow-sm transition-colors duration-200 rounded-2xl p-6 md:p-8">
                <div className="flex items-center justify-between mb-5 pb-3 border-b border-gray-200">
                    <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                        <Calendar size={16} className="text-primary" />
                        Active Campaigns
                    </h3>
                    <span className="bg-gray-100 text-gray-600 px-3 py-1 rounded text-sm font-medium">
                        {promotions.length} Total
                    </span>
                </div>

                {promotions.length === 0 ? (
                    <div className="py-16 flex flex-col items-center justify-center">
                        <AlertCircle size={40} className="text-gray-300 mb-3" />
                        <p className="text-sm text-gray-500">
                            No campaigns found. Create one to get started!
                        </p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {promotions.map((promo, index) => (
                            <div
                                key={promo._id}
                                className={`group relative bg-white border-2 border-gray-100 shadow-sm hover:border-primary-light hover:shadow-md rounded-2xl p-4 flex flex-col md:flex-row items-start md:items-center gap-4 transition-all ${promo.status === "ACTIVE"
                                    ? "opacity-100"
                                    : "opacity-60"
                                    }`}
                            >
                                {/* Drag Handles / Order */}
                                <div className="flex flex-col gap-1 items-center justify-center mr-2">
                                    <button
                                        disabled={index === 0 || Boolean(action)}
                                        aria-label="Move promotion up"
                                        aria-busy={action?.id === promo._id && action.type === "up"}
                                        onClick={() => handleMove(index, "up")}
                                        className="w-6 h-6 rounded bg-white border border-gray-300 flex items-center justify-center text-gray-400 hover:text-primary hover:border-primary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {action?.id === promo._id && action.type === "up" ? <Loader2 size={12} className="motion-safe:animate-spin" /> : <ArrowUp size={12} />}
                                    </button>
                                    <span className="text-xs font-medium text-gray-400">
                                        {index + 1}
                                    </span>
                                    <button
                                        disabled={
                                            index === promotions.length - 1 ||
                                            Boolean(action)
                                        }
                                        aria-label="Move promotion down"
                                        aria-busy={action?.id === promo._id && action.type === "down"}
                                        onClick={() =>
                                            handleMove(index, "down")
                                        }
                                        className="w-6 h-6 rounded bg-white border border-gray-300 flex items-center justify-center text-gray-400 hover:text-primary hover:border-primary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {action?.id === promo._id && action.type === "down" ? <Loader2 size={12} className="motion-safe:animate-spin" /> : <ArrowDown size={12} />}
                                    </button>
                                </div>

                                {/* Icon Type */}
                                <div className="w-12 h-12 shrink-0 bg-primary-pale rounded-2xl flex items-center justify-center text-primary-dark group-hover:bg-primary group-hover:text-white transition-colors">
                                    {promo.type === "FLASH_DEAL" ? (
                                        <Zap size={18} />
                                    ) : (
                                        <Percent size={18} />
                                    )}
                                </div>

                                {/* Info */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <h4 className="text-base font-bold text-gray-900 truncate group-hover:text-primary transition-colors">
                                            {promo.title}
                                        </h4>
                                        <span
                                            className={`px-2 py-0.5 rounded text-xs font-black uppercase tracking-widest border ${promo.status === "ACTIVE"
                                                ? "bg-green-50 text-green-700 border-green-200"
                                                : promo.status === "SCHEDULED"
                                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                                    : promo.status === "EXPIRED"
                                                        ? "bg-red-50 text-red-700 border-red-200"
                                                        : "bg-gray-100 text-gray-600 border-gray-200"
                                                }`}
                                        >
                                            {promo.status}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-3 text-xs text-gray-500">
                                        <span className="flex items-center gap-1">
                                            <Calendar size={12} />
                                            {format(
                                                new Date(promo.startTime),
                                                "MMM dd",
                                            )}{" "}
                                            -{" "}
                                            {format(
                                                new Date(promo.endTime),
                                                "MMM dd, yyyy",
                                            )}
                                        </span>
                                        <span className="flex items-center gap-1">
                                            {promo.discountType === "PERCENTAGE"
                                                ? `${promo.discountValue}% OFF`
                                                : `PKR ${promo.discountValue} OFF`}
                                        </span>
                                        <span>
                                            {promo.productCount ?? promo.products?.length ?? 0} Products
                                        </span>
                                    </div>
                                </div>

                                {/* Actions */}
                                <div className="flex items-center gap-2 mt-4 md:mt-0 w-full md:w-auto justify-end border-t md:border-t-0 border-gray-200 pt-3 md:pt-0">
                                    <button
                                        onClick={() =>
                                            navigate(
                                                `/admin-dashboard/promotions/create?id=${promo._id}`,
                                            )
                                        }
                                        className="w-8 h-8 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-primary-pale hover:text-primary hover:border-primary flex items-center justify-center transition-colors"
                                        title="Edit Promotion"
                                    >
                                        <FilePenLine size={14} />
                                    </button>

                                    {promo.status !== "EXPIRED" && (
                                        <button
                                            onClick={() =>
                                                handleStatusToggle(promo)
                                            }
                                            disabled={Boolean(action)}
                                            aria-busy={action?.id === promo._id && action.type === "status"}
                                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${promo.status === "ACTIVE"
                                                ? "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                                                : "bg-green-50 border-green-200 text-green-700 hover:bg-green-100"
                                                }`}
                                        >
                                            {action?.id === promo._id && action.type === "status" ? "Updating…" : promo.status === "ACTIVE" ? (
                                                <>
                                                    <ToggleRight size={14} />
                                                    Deactivate
                                                </>
                                            ) : (
                                                <>
                                                    <ToggleLeft size={14} />
                                                    Activate
                                                </>
                                            )}
                                        </button>
                                    )}

                                    <button
                                        onClick={() => handleDelete(promo._id)}
                                        disabled={Boolean(action)}
                                        aria-label="Delete promotion"
                                        aria-busy={action?.id === promo._id && action.type === "delete"}
                                        className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                                    >
                                        {action?.id === promo._id && action.type === "delete" ? (
                                            <Loader2
                                                size={14}
                                                className="motion-safe:animate-spin"
                                            />
                                        ) : (
                                            <Trash2 size={14} />
                                        )}
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PromotionManager;
