import Pagination from "../../Components/Pagination.jsx";
import { fetchCheckoutPrescriptionImage, fetchPrescriptionDetail } from "../../api/hooks/prescription.api.js";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import {
    useGetAllPrescriptions,
    useUpdatePrescriptionStatus,
    useDeletePrescription,
    useMarkPrescriptionViewed
} from "../../api/hooks/prescription.api.js";
import { Eye, Trash2, X, Check, Loader, Printer, Download } from "lucide-react";
import { useSocket, SOCKET_EVENTS } from "../../context/SocketContext";
import { useQueryClient } from "@tanstack/react-query";

const PrescriptionsList = () => {
    const [page, setPage] = useState(1);
    const [openedPrescription, setOpenedPrescription] = useState(null);
    const { data: prescriptionsData, loading: loading, error: queryError } = useGetAllPrescriptions(page);
    const { updatePrescriptionStatus } = useUpdatePrescriptionStatus();
    const { deletePrescription } = useDeletePrescription();
    const { socket } = useSocket();
    const queryClient = useQueryClient();

    const prescriptions = prescriptionsData?.prescriptions || [];
    const [reopenTarget, setReopenTarget] = useState(null);
    const [reopenReason, setReopenReason] = useState("");
    const [decisionBusy, setDecisionBusy] = useState(false);
    const [decisionError, setDecisionError] = useState("");
    const [selectedImage, setSelectedImage] = useState(null);
    const [viewingId, setViewingId] = useState(null);
    const viewRequest = useRef(null);
    useEffect(() => () => viewRequest.current?.abort(), []);
    useEffect(() => {
        if (!selectedImage?.startsWith("blob:")) return;
        return () => URL.revokeObjectURL(selectedImage);
    }, [selectedImage]);

    const getImageUrl = (img) => {
        if (!img) return "https://placehold.co/600x800/F4F8EE/74AA34?text=No+Image";
        if (img.startsWith("blob:") || img.startsWith("http://") || img.startsWith("https://")) return img;
        const endpoint = import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT;
        if (endpoint) {
            return `${endpoint.replace(/\/+$/, "")}/${img.replace(/^\/+/, "")}`;
        }
        return img;
    };

    // Live socket listener for instant prescription uploads
    useEffect(() => {
        if (!socket) return;

        const handleNewPrescription = () => {
            queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
        };

        socket.on(SOCKET_EVENTS.PRESCRIPTION_NEW, handleNewPrescription);
        return () => socket.off(SOCKET_EVENTS.PRESCRIPTION_NEW, handleNewPrescription);
    }, [socket, queryClient]);

    const handleStatusChange = async (id, newStatus, options = {}) => {
        setDecisionBusy(true); setDecisionError("");
        try {
            const data = await updatePrescriptionStatus(id, newStatus, { expectedStatus: prescriptions.find(p => p._id === id)?.status, ...options });
            if (data.success) {
                toast.success("Status updated successfully");
                setReopenTarget(null); setReopenReason("");
            }
        } catch (error) {
            setDecisionError(error.response?.data?.message || "Failed to update status");
        } finally { setDecisionBusy(false); }
    };

    const handleDelete = async (id) => {
        if (!window.confirm("Are you sure you want to archive this prescription?")) return;

        try {
            const data = await deletePrescription(id);
            if (data.success) {
                toast.success("Prescription archived successfully");
            }
        } catch (error) {
            toast.error("Failed to delete prescription");
        }
    };

    const { markAsViewed } = useMarkPrescriptionViewed();

    const handleViewImage = async p => {
        viewRequest.current?.abort();
        const request = new AbortController();
        viewRequest.current = request;
        setViewingId(p._id);
        try {
            const detail = await fetchPrescriptionDetail(p._id, request.signal);
            const checkout = Boolean(detail.checkoutItems?.length);
            const image = checkout ? await fetchCheckoutPrescriptionImage(p._id, request.signal) : null;
            if (request.signal.aborted) return;
            setOpenedPrescription(detail);
            setSelectedImage(image ? URL.createObjectURL(image) : detail.image);
            if (checkout) {
                queryClient.invalidateQueries({ queryKey: ["prescriptions"] });
                queryClient.invalidateQueries({ queryKey: ["unread-prescriptions-count"] });
            } else if (!detail.isViewed) await markAsViewed(p._id);
        } catch {
            if (!request.signal.aborted) toast.error("Could not load the prescription document.");
        } finally {
            if (viewRequest.current === request && !request.signal.aborted) setViewingId(null);
        }
    };

    const handlePrint = (item) => {
        if (!item) return;
        const imgPath = typeof item === "string" ? item : item.image;
        const escape = value => String(value ?? "").replace(/[&<>"']/g, character =>
            ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
        const url = escape(getImageUrl(imgPath));
        const patientName = escape(item.name || item.userId?.name || "Customer");
        const patientPhone = escape(item.phone || item.userId?.phone || "N/A");
        const patientAddress = escape(item.address?.text || "N/A");
        const uploadDate = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : new Date().toLocaleDateString();
        const status = escape((item.status || "Pending").toUpperCase());

        const printWindow = window.open("", "_blank", "width=900,height=1100");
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

                <script>
                    const img = document.getElementById('print-image');
                    const triggerPrint = () => {
                        window.focus();
                        window.print();
                        setTimeout(() => { window.close(); }, 400);
                    };

                    if (img.complete) {
                        setTimeout(triggerPrint, 250);
                    } else {
                        img.onload = () => setTimeout(triggerPrint, 250);
                        img.onerror = () => {
                            alert('Error loading image for print.');
                            window.close();
                        };
                    }
                </script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(htmlContent);
        printWindow.document.close();
    };

    const handleDownload = (img) => {
        const url = getImageUrl(img);
        const a = document.createElement("a");
        a.href = url;
        a.download = "Prescription.jpg";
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

    if (queryError) return <QueryError />;

    if (loading) return <PageLoading variant="table" />;

    return (
        <div className="p-6">
            <h1 className="text-3xl font-display text-gray-900 mb-6">Prescriptions Management</h1>

            {decisionError && <p role="alert" className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">{decisionError}</p>}
            {reopenTarget && <form onSubmit={e => { e.preventDefault(); handleStatusChange(reopenTarget._id, "pending", { action: "reopen", reason: reopenReason }); }} className="mb-5 space-y-3 rounded-xl border bg-white p-5"><h3 className="font-semibold">Reopen prescription for {reopenTarget.name}</h3><label className="block text-sm">Reason<input required maxLength={1000} value={reopenReason} onChange={e => setReopenReason(e.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label><button disabled={decisionBusy} className="rounded-lg bg-primary px-4 py-2 text-white">Reopen for review</button><button type="button" className="ml-4" onClick={() => setReopenTarget(null)}>Cancel</button></form>}
            {<div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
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
                                        <td colSpan="5" className="px-6 py-10 text-center text-gray-500">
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
                                                <div className="text-xs text-gray-500 font-normal mt-0.5">{p.status}</div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className="text-xs text-gray-600">Open document for details</span>
                                            </td>
                                            <td className="px-6 py-4">
                                                <select
                                                    value={p.status}
                                                    aria-label={`Status for ${p.name}`}
                                                    disabled={decisionBusy || ["completed", "rejected"].includes(p.status)}
                                                    onChange={event => {
                                                        const status = event.target.value;
                                                        const action = p.checkoutItems?.length && status === "completed" ? "approve_checkout" : undefined;
                                                        void handleStatusChange(p._id, status, { action });
                                                    }}
                                                    className="text-xs border border-gray-200 rounded p-1 outline-none font-semibold text-gray-700 bg-white"
                                                >
                                                    <option disabled={p.status !== "pending" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("pending")} value="pending">Pending</option>
                                                    <option disabled={p.status !== "processing" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("processing")} value="processing">Processing</option>
                                                    <option disabled={p.status !== "completed" && (p.status !== "processing" || (p.checkoutItems?.length > 0 && !p.isViewed))}
                                                        value="completed">{p.checkoutItems?.length ? "Approve checkout" : "Completed"}</option>
                                                    <option disabled={p.status !== "rejected" && !({ pending: ["processing", "rejected"], processing: ["completed", "rejected"] }[p.status] || []).includes("rejected")} value="rejected">Rejected</option>
                                                </select>
                                                {!p.checkoutItems?.length && ["completed", "rejected"].includes(p.status) && <button type="button" onClick={() => { setReopenTarget(p); setReopenReason(""); setDecisionError(""); }} className="mt-2 rounded-lg border px-3 py-2 text-sm">Reopen with reason</button>}
                                                <div className="mt-1">{getStatusBadge(p.status)}</div>
                                            </td>
                                            <td className="px-6 py-4 max-w-[200px] truncate text-xs">
                                                {"Open document for notes"}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center justify-end gap-3">


                                                    <button
                                                        onClick={() => handleViewImage(p)}
                                                        disabled={viewingId === p._id}
                                                        className="text-blue-500 hover:text-primary-dark bg-primary-pale p-1.5 rounded relative cursor-pointer transition-colors"
                                                        title="View Image"
                                                    >
                                                        {!p.isViewed && (
                                                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse border border-white"></span>
                                                        )}
                                                        {viewingId === p._id ? <Loader size={16} className="animate-spin" aria-label="Loading document" /> : <Eye size={16} />}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(p._id)}
                                                        className="text-red-500 hover:text-red-700 bg-red-50 p-1.5 rounded cursor-pointer transition-colors"
                                                        title="Delete"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>}

            <Pagination currentPage={page} totalPages={prescriptionsData?.pagination?.totalPages} onPageChange={setPage} />

            {/* Image Modal with Print Toolbar */}
            {selectedImage && (
                <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center p-4 bg-black/85 backdrop-blur-xs">
                    {/* Top Action Bar */}
                    <div className="absolute top-5 right-6 flex items-center gap-4 z-10">
                        <button
                            onClick={() => handlePrint({ ...openedPrescription, image: selectedImage })}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-semibold backdrop-blur transition-all cursor-pointer"
                            title="Print Prescription"
                        >
                            <Printer size={15} /> Print
                        </button>
                        <button
                            onClick={() => handleDownload(selectedImage)}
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

                    <div className="flex max-h-[85vh] max-w-4xl flex-col items-center overflow-auto p-2">
                        <img
                            src={getImageUrl(selectedImage)}
                            alt="Prescription Preview"
                            className="max-h-[70vh] max-w-full shrink-0 rounded-xl bg-white object-contain shadow-2xl"
                        />
                        {openedPrescription?.checkoutItems?.length > 0 && <ul aria-label="Checkout items"
                            className="mt-3 w-full space-y-1 rounded-xl bg-white p-3 text-sm text-gray-900">
                            {openedPrescription.checkoutItems.map(item => <li key={item.product + ":" + (item.variantId || "")}>
                                {item.name}{item.variantName && " · " + item.variantName} × {item.quantity}
                            </li>)}
                        </ul>}
                    </div>
                </div>
            )}
        </div>
    );
};

export default PrescriptionsList;
