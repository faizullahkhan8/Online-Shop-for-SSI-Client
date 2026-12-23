import { useRef, useState } from "react";
import { Download, FileText, Printer } from "lucide-react";
import { receiptHtml } from "../utils/orderReceipt";

const actionStyle = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 hover:border-primary/40 hover:bg-primary-pale/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-dark disabled:opacity-50";

function saveCopy(receipt, name) {
    const url = URL.createObjectURL(new Blob([receiptHtml(receipt)], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.html`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function printCopy(receipt) {
    return new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.title = "Printable order confirmation";
        frame.tabIndex = -1;
        frame.setAttribute("aria-hidden", "true");
        frame.style.cssText = "position:fixed;bottom:0;right:0;width:0;height:0;border:0";
        const timeout = setTimeout(() => {
            frame.remove();
            reject(new Error("Print preview could not be opened."));
        }, 8_000);
        frame.onload = () => {
            clearTimeout(timeout);
            try {
                const printWindow = frame.contentWindow;
                if (!printWindow) throw new Error("Print preview unavailable.");
                printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
                printWindow.focus();
                printWindow.print();
                resolve();
                setTimeout(() => frame.remove(), 300_000);
            } catch (error) {
                frame.remove();
                reject(error);
            }
        };
        frame.srcdoc = receiptHtml(receipt);
        document.body.append(frame);
    });
}

export default function OrderReceiptActions({ receipt }) {
    const [busy, setBusy] = useState("");
    const exporting = useRef(false);
    const [feedback, setFeedback] = useState(null);
    const name = `zada-order-${receipt.reference}`;
    const run = async (action, perform, message) => {
        if (exporting.current) return;
        exporting.current = true;
        setBusy(action);
        setFeedback(null);
        try {
            await perform();
            if (message) setFeedback({ message });
        } catch {
            setFeedback({ error: true, message: "Could not complete that action. Please try again." });
        } finally {
            exporting.current = false;
            setBusy("");
        }
    };
    return <section aria-label="Order confirmation actions" className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 sm:p-5">
        <div>
            <h2 className="font-bold text-gray-900">Keep a copy of your order</h2>
            <p className="text-sm text-gray-600">Save an offline copy, download a PDF, or print the confirmation.</p>
        </div>
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
            <button type="button" className={actionStyle} disabled={Boolean(busy)}
                onClick={() => run("save", () => saveCopy(receipt, name), "Order copy download started.")}>
                <Download size={17} aria-hidden="true" /> Save copy
            </button>
            <button type="button" className={actionStyle} disabled={Boolean(busy)}
                aria-busy={busy === "pdf"}
                onClick={() => run("pdf", async () => {
                    const { createOrderReceiptPdf } = await import("../utils/orderReceiptPdf");
                    createOrderReceiptPdf(receipt).save(`${name}.pdf`);
                }, "PDF download started.")}>
                <FileText size={17} aria-hidden="true" /> {busy === "pdf" ? "Preparing PDF…" : "Download PDF"}
            </button>
            <button type="button" className={actionStyle} disabled={Boolean(busy)}
                onClick={() => run("print", () => printCopy(receipt))}>
                <Printer size={17} aria-hidden="true" /> {busy === "print" ? "Opening…" : "Print"}
            </button>
        </div>
        <p role="status" className="sr-only">{busy === "pdf" ? "Preparing PDF…" : busy === "print" ? "Opening print view…" : ""}</p>
        {feedback && <p role={feedback.error ? "alert" : "status"} className={`text-sm ${feedback.error ? "text-red-700" : "text-green-800"}`}>{feedback.message}</p>}
    </section>;
}
