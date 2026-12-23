import { jsPDF } from "jspdf";

const clean = value => String(value ?? "").replace(/[\x00-\x1F\x7F]/g, " ");

export function createOrderReceiptPdf(receipt) {
    const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
    pdf.setProperties({ title: `Zada Pharmacy order ${clean(receipt.reference)}` });
    const left = 15;
    const right = 195;
    const bottom = 279;
    const lineHeight = 5;
    let y;

    const text = (value, x, top, options) => pdf.text(clean(value), x, top, options);
    const wrap = (value, width) => pdf.splitTextToSize(clean(value), width);
    const startPage = (first = false) => {
        if (!first) pdf.addPage();
        pdf.setFillColor("#386742");
        pdf.rect(left, 14, right - left, 2, "F");
        pdf.setTextColor("#305d3a");
        pdf.setFont("helvetica", "bold").setFontSize(11);
        text("ZADA PHARMACY", left, 23);
        pdf.setTextColor("#182721").setFontSize(first ? 22 : 14);
        text("Order confirmation", left, 33);
        pdf.setFont("helvetica", "normal").setFontSize(10);
        text(`Order ${receipt.id}`, left, 40);
        y = 48;
    };
    const reserve = height => { if (y + height > bottom) startPage(); };
    const paragraph = value => {
        for (const line of wrap(value, right - left)) {
            reserve(lineHeight);
            text(line, left, y);
            y += lineHeight;
        }
    };
    const tableHeader = () => {
        pdf.setFillColor("#eef4ef");
        pdf.rect(left, y - 4, right - left, 7, "F");
        pdf.setFont("helvetica", "bold");
        text("Item", left + 2, y);
        text("Qty", 117, y, { align: "right" });
        text("Unit price", 154, y, { align: "right" });
        text("Amount", right - 2, y, { align: "right" });
        pdf.setFont("helvetica", "normal");
        y += 9;
    };

    startPage(true);
    paragraph([receipt.date && `${receipt.date} PKT`, receipt.status].filter(Boolean).join(" | "));
    paragraph(`Payment: ${receipt.method} | ${receipt.paymentStatus}`);
    paragraph(`${receipt.delivery}: ${receipt.recipient}`);
    if (!receipt.pickup) receipt.address.forEach(paragraph);
    y += 5;
    reserve(14);
    tableHeader();
    for (const item of receipt.lines) {
        const description = [item.name, item.variant, item.cancelled && "Cancelled"].filter(Boolean).join(" / ");
        const parts = wrap(description, 89);
        if (y + parts.length * lineHeight + 4 > bottom && y > 57) {
            startPage();
            tableHeader();
        }
        for (const [index, part] of parts.entries()) {
            if (y + lineHeight > bottom) {
                startPage();
                tableHeader();
            }
            text(part, left + 2, y);
            if (index === 0) {
                text(item.quantity, 117, y, { align: "right" });
                text(item.unitPrice, 154, y, { align: "right" });
                text(item.total, right - 2, y, { align: "right" });
            }
            y += lineHeight;
        }
        pdf.setDrawColor("#d9e4da").line(left, y - 2, right, y - 2);
        y += 2;
    }
    y += 5;
    reserve(receipt.totals.length * 6);
    for (const [label, value] of receipt.totals) {
        pdf.setFont("helvetica", label === "Order total" ? "bold" : "normal");
        text(label, 122, y);
        text(value, right - 2, y, { align: "right" });
        y += 6;
    }
    return pdf;
}
