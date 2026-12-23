const moneyFormat = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const statusNames = { pending: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" };

export function orderReceipt(order) {
    const payment = order.payment ?? {};
    const method = payment.method?.trim() || "";
    const cashOnDelivery = /^(cod|cash on delivery)$/i.test(method);
    const paid = payment.ispaid === true;
    const cancelled = order.status === "cancelled";
    const pickup = order.shippingMethod === "pickup";
    const currency = /^[A-Z]{3}$/.test(order.currency) ? order.currency : "PKR";
    const money = amount => `${currency} ${moneyFormat.format(Number(amount) || 0)}`;
    const paymentStatus = paid ? "Paid" : cancelled ? "Cancelled" : cashOnDelivery
        ? (pickup ? "Due at pickup" : "Due on delivery") : "Payment pending";
    const recipient = order.recipient ?? {};
    const date = new Date(order.createdAt);
    const lines = (order.items ?? []).map(item => ({
        id: item._id,
        name: item.name || item.product?.name || "Product",
        variant: item.variantName,
        quantity: item.quantity,
        unitPrice: money(item.price),
        amount: Number(item.totalAmount ?? item.quantity * item.price) || 0,
        cancelled: item.status === "cancelled",
    }));
    const totals = [
        ["Subtotal", money(lines.reduce((sum, line) => sum + (line.cancelled ? 0 : line.amount), 0))],
        ["Tax", money(order.taxAmount)],
        ["Shipping", money(order.shippingFee)],
        ["Order total", money(order.grandTotal ?? order.totalAmount)],
    ];
    if (paid && payment.paidAmount != null) totals.push(["Payment recorded", money(payment.paidAmount)]);
    return {
        id: order._id,
        reference: order._id.slice(0, 8).toUpperCase(),
        date: Number.isNaN(date.getTime()) ? "" : dateFormat.format(date),
        status: statusNames[order.status] ?? "Order received",
        method: cashOnDelivery ? "Cash on Delivery" : method || "Unavailable",
        paymentStatus, paid, cancelled, pickup,
        delivery: pickup ? "Store pickup" : order.shippingMethod && order.shippingMethod !== "standard" ? order.shippingMethod : "Standard delivery",
        recipient: recipient.name || order.userId?.name || order.user?.name || "Customer",
        address: [recipient.street, recipient.addressLine2,
            [recipient.city, recipient.state, recipient.postalCode].filter(Boolean).join(", "), recipient.country,
        ].filter(Boolean),
        lines: lines.map(line => ({ ...line, total: money(line.amount) })),
        totals,
    };
}

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

export function receiptHtml(receipt) {
    const e = escapeHtml;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Zada Pharmacy | Order ${e(receipt.reference)}</title>
<style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:14px/1.5 system-ui,sans-serif;color:#182721;margin:24px auto;padding:0 16px;max-width:760px;overflow-wrap:anywhere}
header{border-top:5px solid #386742;padding:18px 0;border-bottom:1px solid #d9e4da}h1{font-size:26px;margin:0}h2{font-size:16px;margin:0 0 6px}p{margin:3px 0}.brand{color:#305d3a;font-weight:700}.details{display:flex;flex-wrap:wrap;gap:18px;margin:18px 0}.details section{flex:1 1 225px}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}th,td{padding:8px;border-bottom:1px solid #d9e4da;text-align:left;vertical-align:top}th{background:#eef4ef}.number{text-align:right;font-variant-numeric:tabular-nums}.totals{margin:18px 0 0 auto;width:min(100%,300px)}.totals p{display:flex;justify-content:space-between;gap:12px}.totals p:last-child{font-weight:700;border-top:1px solid #d9e4da;padding-top:6px}tr,.details section,.totals{break-inside:avoid}
@media print{body{margin:0;padding:0}}
</style></head><body>
<header><p class="brand">Zada Pharmacy</p><h1>Order confirmation</h1><p>Order ${e(receipt.id)}</p><p>${e(receipt.date)} ${receipt.date ? "PKT" : ""} · ${e(receipt.status)}</p></header>
<div class="details"><section><h2>Payment</h2><p>${e(receipt.method)}</p><p>${e(receipt.paymentStatus)}</p></section>
<section><h2>${e(receipt.delivery)}</h2><p>${e(receipt.recipient)}</p>${receipt.pickup ? "" : receipt.address.map(line => `<p>${e(line)}</p>`).join("")}</section></div>
<table><thead><tr><th scope="col">Item</th><th scope="col" class="number">Qty</th><th scope="col" class="number">Unit price</th><th scope="col" class="number">Amount</th></tr></thead>
<tbody>${receipt.lines.map(line => `<tr><td>${e(line.name)}${line.variant ? `<br>${e(line.variant)}` : ""}${line.cancelled ? "<br>Cancelled" : ""}</td>
<td class="number">${e(line.quantity)}</td><td class="number">${e(line.unitPrice)}</td><td class="number">${e(line.total)}</td></tr>`).join("")}</tbody></table>
<div class="totals">${receipt.totals.map(([label, value]) => `<p><span>${e(label)}</span><span>${e(value)}</span></p>`).join("")}</div>
</body></html>`;
}
