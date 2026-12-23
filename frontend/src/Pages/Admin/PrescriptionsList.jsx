import { usePendingActions } from "../../hooks/usePendingActions";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
    useGetAllPrescriptions,
    useUpdatePrescriptionStatus,
    useDeletePrescription,
    viewPrescriptionDocument,
} from "../../api/hooks/prescription.api.js";
import { Eye, Trash2, X, Check, Loader, Printer, Download, MapPin } from "lucide-react";
import { useSocket, SOCKET_EVENTS } from "../../context/SocketContext";
import { useQueryClient } from "@tanstack/react-query";
import Pagination from "../../Components/Pagination";
import { useSelector } from "react-redux";

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

const PrescriptionsList = () => {
    const [page, setPage] = useState(1);
    const [status, setStatus] = useState("");
    const isAdmin = useSelector(state => state.auth.user?.role === "admin");
    const { data: prescriptionsData, loading, error: queryError, refetch } = useGetAllPrescriptions({ page, status });
    const { updatePrescriptionStatus } = useUpdatePrescriptionStatus();
    const { deletePrescription } = useDeletePrescription();
    const { socket } = useSocket();
    const queryClient = useQueryClient();

    const prescriptions = prescriptionsData?.prescriptions || [];
    const [reopenTarget, setReopenTarget] = useState(null);
    const [reopenReason, setReopenReason] = useState("");
    const { pending, run, isLocked } = usePendingActions();
    const [errors, setErrors] = useState({});
    const setRowError = (id, message) => setErrors(previous => ({ ...previous, [id]: message }));
    const reopenBusy = Boolean(reopenTarget && pending[reopenTarget._id]);
    const [selectedImage, setSelectedImage] = useState(null);

    // Live socket listener for instant prescription uploads
    useEffect(() => {
        if (!socket) return;

        const refresh = () => queryClient.invalidateQueries({ queryKey: ["prescriptions", "all"] });
        socket.on(SOCKET_EVENTS.PRESCRIPTION_NEW, refresh);
        socket.on(SOCKET_EVENTS.PRESCRIPTION_STATUS_UPDATED, refresh);
        return () => {
            socket.off(SOCKET_EVENTS.PRESCRIPTION_NEW, refresh);
            socket.off(SOCKET_EVENTS.PRESCRIPTION_STATUS_UPDATED, refresh);
        };
    }, [socket, queryClient]);

    const handleStatusChange = (id, newStatus, options = {}) => run(id, "Updating status…", async () => {
        setRowError(id, "");
        try {
            const data = await updatePrescriptionStatus(id, newStatus, { expectedStatus: prescriptions.find(p => p._id === id)?.status, ...options });
            if (data.success) {
                toast.success("Status updated successfully");
                if (options.action === "reopen") { setReopenTarget(null); setReopenReason(""); }
            }
        } catch (error) {
            setRowError(id, error.response?.data?.message || "Failed to update status");
            if (!error.response || error.response.status === 409) {
                await queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
            }
        }
    });

    const handleDelete = async (id) => {
        if (isLocked(id) || !window.confirm("Are you sure you want to archive this prescription?")) return;
        return run(id, "Archiving…", async () => {
            setRowError(id, "");
            try {
                const data = await deletePrescription(id);
                if (data.success) toast.success("Prescription archived successfully");
            } catch (error) {
                setRowError(id, error.response?.data?.message || "Failed to archive prescription");
            }
        });
    };

    useEffect(() => () => {
        if (selectedImage) URL.revokeObjectURL(selectedImage.url);
    }, [selectedImage]);

    const openDocument = (prescription, action = "view") => run(prescription._id, "Opening document…", async () => {
        setRowError(prescription._id, "");
        const printWindow = action === "print" ? window.open("", "_blank", "width=900,height=1100") : null;
        if (action === "print" && !printWindow) {
            toast.error("Please allow popups in your browser to print prescriptions.");
            return;
        }
        try {
            const blob = await viewPrescriptionDocument(prescription._id);
            const url = URL.createObjectURL(blob);
            if (action === "print") {
                handlePrint({ url, prescription }, printWindow);
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
            } else if (action === "download") {
                handleDownload(url);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            } else {
                setSelectedImage({ url, prescription });
            }
            if (!prescription.isViewed) {
                void queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
                void queryClient.invalidateQueries({ queryKey: ["unread-prescriptions-count"] });
            }
        } catch {
            printWindow?.close();
            setRowError(prescription._id, "Could not open the prescription document. Try again.");
        }
    });

    const handlePrint = ({ url, prescription: item }, printWindow = window.open("", "_blank", "width=900,height=1100")) => {
        const patientName = escapeHtml(item.name || item.userId?.name || "Customer");
        const patientPhone = escapeHtml(item.phone || item.userId?.phone || "N/A");
        const patientAddress = escapeHtml(item.address?.text || "N/A");
        const uploadDate = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : new Date().toLocaleDateString();
        const status = escapeHtml((item.status || "Pending").toUpperCase());

        if (!printWindow) {
            toast.error("Please allow popups in your browser to print prescriptions.");
            return;
        }

        const htmlContent = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Prescription - ${patientName}</title>
                <style>
                    @page {
                        size: A4 portrait;
                        margin: 8mm 10mm;
                    }
                    * {
                        box-sizing: border-box;
                        margin: 0;
                        padding: 0;
                    }
                    html, body {
                        width: 100%;
                        height: 100%;
                        background-color: #ffffff;
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        color: #111827;
                    }
                    body {
                        display: flex;
                        flex-direction: column;
                        justify-content: space-between;
                        padding: 10px;
                        height: 100vh;
                        max-height: 100vh;
                        overflow: hidden;
                    }
                    .header {
                        border-bottom: 2px solid #1e4d28;
                        padding-bottom: 6px;
                        margin-bottom: 8px;
                        display: flex;
                        justify-content: space-between;
                        align-items: flex-end;
                    }
                    .brand-title {
                        font-size: 18px;
                        font-weight: 900;
                        color: #1e4d28;
                        letter-spacing: -0.5px;
                    }
                    .brand-sub {
                        font-size: 10px;
                        color: #6b7280;
                        font-weight: 600;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                    }
                    .status-pill {
                        font-size: 10px;
                        font-weight: 800;
                        background: #f0fdf4;
                        color: #166534;
                        border: 1px solid #bbf7d0;
                        padding: 3px 10px;
                        border-radius: 9999px;
                    }
                    .meta-grid {
                        display: grid;
                        grid-template-columns: 1fr 1fr 1fr;
                        gap: 6px;
                        font-size: 11px;
                        background: #f9fafb;
                        border: 1px solid #f3f4f6;
                        border-radius: 6px;
                        padding: 6px 10px;
                        margin-bottom: 8px;
                    }
                    .meta-item strong {
                        display: block;
                        font-size: 9px;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                        color: #6b7280;
                    }
                    .meta-item span {
                        font-weight: 700;
                        color: #1f2937;
                    }
                    .image-container {
                        flex: 1;
                        min-height: 0;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        background: #fdfdfd;
                        border: 1px solid #e5e7eb;
                        border-radius: 6px;
                        padding: 4px;
                        overflow: hidden;
                    }
                    .image-container img {
                        max-width: 100%;
                        max-height: 100%;
                        width: auto;
                        height: auto;
                        object-fit: contain;
                        display: block;
                        margin: auto;
                    }
                    .footer {
                        margin-top: 6px;
                        padding-top: 4px;
                        border-top: 1px dashed #e5e7eb;
                        font-size: 9px;
                        color: #9ca3af;
                        text-align: center;
                    }
                    @media print {
                        body {
                            padding: 0;
                            height: 100%;
                            max-height: 100%;
                        }
                        .image-container {
                            border: none;
                            background: transparent;
                            padding: 0;
                        }
                        .image-container img {
                            max-height: calc(100vh - 110px);
                            page-break-inside: avoid;
                        }
                    }
                </style>
            </head>
            <body>
                <div>
                    <div class="header">
                        <div>
                            <div class="brand-title">ZADA PHARMACY</div>
                            <div class="brand-sub">Prescription Verification & Order Document</div>
                        </div>
                        <div>
                            <span class="status-pill">STATUS: ${status}</span>
                        </div>
                    </div>

                    <div class="meta-grid">
                        <div class="meta-item">
                            <strong>Customer / Patient</strong>
                            <span>${patientName}</span>
                        </div>
                        <div class="meta-item">
                            <strong>Contact Phone</strong>
                            <span>${patientPhone}</span>
                        </div>
                        <div class="meta-item">
                            <strong>Date Uploaded</strong>
                            <span>${uploadDate}</span>
                        </div>
                        <div class="meta-item" style="grid-column: span 3;">
                            <strong>Delivery Address</strong>
                            <span>${patientAddress}</span>
                        </div>
                    </div>
                </div>

                <div class="image-container">
                    <img id="print-image" src="${url}" alt="Prescription Document" />
                </div>

                <div class="footer">
                    Printed on ${new Date().toLocaleString()} • Zada Pharmacy Management System
                </div>

            </body>
            </html>
        `;

        if (printWindow.closed) return;
        printWindow.opener = null;
        printWindow.document.open();
        printWindow.document.write(htmlContent);
        printWindow.document.close();
        const image = printWindow.document.getElementById("print-image");
        const print = async () => {
            try {
                await image.decode();
                if (printWindow.closed) return;
                printWindow.focus();
                printWindow.print();
                setTimeout(() => printWindow.close(), 400);
            } catch {
                printWindow.close();
                toast.error("Could not load the prescription for printing.");
            }
        };
        void print();
    };

    const handleDownload = (url) => {
        const a = document.createElement("a");
        a.href = url;
        a.download = "Prescription.webp";
        a.target = "_blank";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    const getStatusBadge = (status) => {
        switch(status) {
            case "pending": return <span className="px-2.5 py-1 bg-yellow-100 text-yellow-800 text-xs font-semibold rounded-full">Pending</span>;
            case "processing": return <span className="px-2.5 py-1 bg-primary-light text-blue-800 text-xs font-semibold rounded-full">Processing</span>;
            case "completed": return <span className="px-2.5 py-1 bg-green-100 text-green-800 text-xs font-semibold rounded-full">Completed</span>;
            case "rejected": return <span className="px-2.5 py-1 bg-red-100 text-red-800 text-xs font-semibold rounded-full">Rejected</span>;
            default: return null;
        }
    };

    return (
        <div className="p-6">
            <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-3xl font-display text-gray-900">Prescriptions Management</h1>
                    {prescriptionsData?.pagination && <p className="mt-1 text-sm text-gray-600">{prescriptionsData.pagination.total} matching prescriptions</p>}
                </div>
                <label className="grid gap-1 text-sm font-semibold text-gray-700">
                    Prescription status
                    <select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }} className="min-h-11 rounded-xl border border-gray-300 bg-white px-3">
                        <option value="">All statuses</option>
                        <option value="pending">Pending</option>
                        <option value="processing">Processing</option>
                        <option value="completed">Completed</option>
                        <option value="rejected">Rejected</option>
                    </select>
                </label>
            </header>

            {queryError && <QueryError onRetry={refetch} />}
            {loading && <PageLoading variant="table" />}
            {reopenTarget && <form onSubmit={e => { e.preventDefault(); handleStatusChange(reopenTarget._id, "pending", { action: "reopen", reason: reopenReason }); }} className="mb-5 space-y-3 rounded-xl border bg-white p-5"><h3 className="font-semibold">Reopen prescription for {reopenTarget.name}</h3><label className="block text-sm">Reason<input required maxLength={1000} value={reopenReason} onChange={e => setReopenReason(e.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label><button disabled={reopenBusy} aria-busy={reopenBusy} className="rounded-lg bg-primary px-4 py-2 text-white">{reopenBusy ? "Reopening…" : "Reopen for review"}</button><button type="button" disabled={reopenBusy} className="ml-4" onClick={() => setReopenTarget(null)}>Cancel</button>{errors[reopenTarget._id] && <p role="alert" className="text-sm text-red-800">{errors[reopenTarget._id]}</p>}</form>}
            {prescriptionsData && <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                    <div role="region" aria-label="Prescriptions table" tabIndex={0} className="overflow-x-auto">
                        <table className="w-full text-left text-sm text-gray-600">
                            <thead className="bg-gray-50 text-gray-900 font-semibold border-b border-gray-100">
                                <tr>
                                    <th className="px-6 py-4">Date</th>
                                    <th className="px-6 py-4">Customer Details</th>
                                    <th className="px-6 py-4">Address</th>
                                    <th className="px-6 py-4">Status</th>
                                    <th className="px-6 py-4">Notes</th>
                                    <th className="px-6 py-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {prescriptions.length === 0 ? (
                                    <tr>
                                        <td colSpan="6" className="px-6 py-10 text-center text-gray-500">
                                            No prescriptions found.
                                        </td>
                                    </tr>
                                ) : (
                                    prescriptions.map((p) => (
                                        <tr key={p._id} className="hover:bg-gray-50/50 transition-colors">
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                {new Date(p.createdAt).toLocaleDateString()}
                                            </td>
                                            <td className="px-6 py-4 font-medium text-gray-900">
                                                <div className="flex items-center gap-2">
                                                    {!p.isViewed && (
                                                        <span className="w-2.5 h-2.5 rounded-full bg-red-500 ring-4 ring-red-100 shrink-0 animate-pulse" title="New / Unviewed Prescription" />
                                                    )}
                                                    <span>{p.name || p.userId?.name || "Unknown"}</span>
                                                </div>
                                                <div className="text-xs text-gray-500 font-normal mt-0.5">{p.phone || p.userId?.phone || p.userId?.email || "No phone"}</div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="text-xs text-gray-700 max-w-[200px] truncate">{p.address?.text || "No address text"}</div>
                                                {p.address?.lat && p.address?.lng && (
                                                    <a
                                                        href={`https://www.google.com/maps?q=${p.address.lat},${p.address.lng}`}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="text-xs text-primary hover:text-blue-800 flex items-center gap-1 mt-1 font-medium"
                                                    >
                                                        <MapPin size={12} /> View on Map
                                                    </a>
                                                )}
                                            </td>
                                            <td className="px-6 py-4">
                                                <select
                                                    value={p.status}
                                                    aria-label={`Status for ${p.name}`}
                                                    disabled={Boolean(pending[p._id]) || ["completed", "rejected"].includes(p.status)}
                                                    onChange={(e) => handleStatusChange(p._id, e.target.value, p.checkoutItems?.length && e.target.value === "completed" ? { action: "approve_checkout" } : {})}
                                                    className="text-xs border border-gray-200 rounded p-1 outline-none font-semibold text-gray-700 bg-white"
                                                >
                                                    <option disabled={p.status !== "pending" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("pending")} value="pending">Pending</option>
                                                    <option disabled={p.status !== "processing" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("processing")} value="processing">Processing</option>
                                                    <option disabled={p.status !== "completed" && (p.status !== "processing" || Boolean(p.checkoutItems?.length && !p.isViewed))} value="completed">{p.checkoutItems?.length ? "Approved for checkout" : "Completed"}</option>
                                                    <option disabled={p.status !== "rejected" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("rejected")} value="rejected">Rejected</option>
                                                </select>
                                                <p role="status" className="text-xs text-primary-dark">{pending[p._id]}</p>
                                                {errors[p._id] && <p role="alert" className="text-xs text-red-800">{errors[p._id]}</p>}
                                                {!p.checkoutItems?.length && ["completed", "rejected"].includes(p.status) && <button type="button" disabled={Boolean(pending[p._id]) || reopenBusy} onClick={() => { setReopenTarget(p); setReopenReason(""); setRowError(p._id, ""); }} className="mt-2 rounded-lg border px-3 py-2 text-sm">Reopen with reason</button>}
                                                {p.checkoutItems?.length ? <p className="mt-1 text-xs text-gray-600">{p.consumedOrder ? "Used in an order" : !p.isViewed && "Open the document before approving."}</p> : <div className="mt-1">{getStatusBadge(p.status)}</div>}
                                            </td>
                                            <td className="px-6 py-4 max-w-[200px] truncate text-xs">
                                                {p.checkoutItems?.length ? <ul className="space-y-1 whitespace-normal">
                                                    {p.checkoutItems.map(item => <li key={`${item.product}:${item.variantId || ""}`}>{item.name}{item.variantName ? ` · ${item.variantName}` : ""} × {item.quantity}</li>)}
                                                </ul> : p.notes || "-"}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center justify-end gap-3">
                                                    {!p.checkoutItems?.length && <><button
                                                        disabled={Boolean(pending[p._id])}
                                                        onClick={() => openDocument(p, "print")}
                                                        className="text-gray-500 hover:text-gray-700 bg-gray-50 p-1.5 rounded cursor-pointer transition-colors"
                                                        title="Print Prescription"
                                                    >
                                                        <Printer size={16} />
                                                    </button>
                                                    <button
                                                        disabled={Boolean(pending[p._id])}
                                                        onClick={() => openDocument(p, "download")}
                                                        className="text-green-500 hover:text-green-700 bg-green-50 p-1.5 rounded cursor-pointer transition-colors"
                                                        title="Download"
                                                    >
                                                        <Download size={16} />
                                                    </button></>}
                                                    <button
                                                        disabled={Boolean(pending[p._id])}
                                                        onClick={() => openDocument(p)}
                                                        className="text-blue-500 hover:text-primary-dark bg-primary-pale p-1.5 rounded relative cursor-pointer transition-colors"
                                                        title="View Image"
                                                    >
                                                        {!p.isViewed && (
                                                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse border border-white"></span>
                                                        )}
                                                        <Eye size={16} />
                                                    </button>
                                                    {isAdmin && <button
                                                        disabled={Boolean(pending[p._id])}
                                                        onClick={() => handleDelete(p._id)}
                                                        className="text-red-500 hover:text-red-700 bg-red-50 p-1.5 rounded cursor-pointer transition-colors"
                                                        title="Delete"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>}
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>}
            <Pagination compact currentPage={prescriptionsData?.pagination?.page} totalPages={prescriptionsData?.pagination?.totalPages} onPageChange={setPage} />

            {/* Image Modal with Print Toolbar */}
            {selectedImage && (
                <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center p-4 bg-black/85 backdrop-blur-xs">
                    {/* Top Action Bar */}
                    <div className="absolute top-5 right-6 flex items-center gap-4 z-10">
                        <button
                            onClick={() => handlePrint(selectedImage)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-semibold backdrop-blur transition-all cursor-pointer"
                            title="Print Prescription"
                        >
                            <Printer size={15} /> Print
                        </button>
                        <button
                            onClick={() => handleDownload(selectedImage.url)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-semibold backdrop-blur transition-all cursor-pointer"
                            title="Download Image"
                        >
                            <Download size={15} /> Download
                        </button>
                        <button
                            onClick={() => setSelectedImage(null)}
                            className="p-1.5 bg-white/15 hover:bg-red-500/80 text-white rounded-lg transition-colors cursor-pointer"
                            title="Close"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div className="max-w-4xl max-h-[85vh] p-2 flex items-center justify-center">
                        <img
                            src={selectedImage.url}
                            alt="Prescription Preview"
                            className="max-w-full max-h-[80vh] object-contain rounded-xl shadow-2xl bg-white"
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default PrescriptionsList;
