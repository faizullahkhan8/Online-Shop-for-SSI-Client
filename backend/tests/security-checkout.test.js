process.env.NOTIFICATION_WORKER = "off";
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { io as connectSocket } from "socket.io-client";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import * as db from "../config/localDb.js";
import { getIO } from "../config/socket.js";
import { decrypt } from "../utils/encryption.js";
import { sendSMS } from "../utils/smsService.js";

let replica, server, base, admin, customer, other, adminAuth, customerAuth;
let number = 0;
const sockets = [];
async function request(path, { method = "GET", body, cookie, key = randomUUID() } = {}) {
    const response = await fetch(base + "/api" + path, {
        method, headers: { "Content-Type": "application/json", "Idempotency-Key": key, ...(cookie ? { cookie } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json(),
        cookie: response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
}
async function login(user) {
    const result = await request("/users/login", { method: "POST", body: { email: user.email, password: "local-test-password" } });
    assert.equal(result.status, 200);
    return result;
}
async function product(stock = 10) {
    const category = await db.getLocalCategoryModel().create({ name: `test-category-${++number}` });
    return db.getLocalProductModel().create({ name: `Test product ${number}`, price: 100,
        category: category._id, stock, lowStock: 2 });
}
function orderPayload(item, extra = {}) {
    return { items: [{ product: String(item._id), quantity: 1 }],
        recipient: { name: "Test customer", street: "Test street", city: "Bannu", phone: "00000000000" },
        payment: { method: "COD", ispaid: false }, ...extra };
}
function assertSafe(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value)) {
        assert.ok(!["password", "phoneVerificationOtp", "phoneVerificationExpires"].includes(key), `Unsafe field: ${key}`);
        assertSafe(nested);
    }
}
async function socket(cookie) {
    const client = connectSocket(base, { transports: ["websocket"], forceNew: true,
        reconnection: false, timeout: 3000, extraHeaders: cookie ? { Cookie: cookie } : {} });
    sockets.push(client);
    await Promise.race([
        once(client, "connect"),
        once(client, "connect_error").then(([error]) => { throw error; }),
    ]);
    return client;
}
const acknowledgement = (client, event, ...args) => new Promise((resolve, reject) => {
    client.timeout(2000).emit(event, ...args, (error, value) => error ? reject(error) : resolve(value));
});

describe("P1 and P2 account, shopping, reporting, and socket regressions", { concurrency: false }, () => {
    before(async () => {
        replica = await MongoMemoryReplSet.create({ binary: { version: "7.0.14" }, replSet: { count: 1, ip: "127.0.0.1" } });
        process.env.MONGO_URI_ONLINE = replica.getUri();
        process.env.JWT_ACCESS_SECRET = "isolated-access-test-secret";
        process.env.JWT_REFRESH_SECRET = "isolated-refresh-test-secret";
        process.env.PORT = "0";
        process.env.SMS_GATE_USERNAME = "";
        process.env.SMS_GATE_PASSWORD = "";
        process.env.TWILIO_ACCOUNT_SID = "";
        process.env.TWILIO_AUTH_TOKEN = "";
        process.env.TWILIO_FROM = "";
        process.env.ENCRYPTION_KEY = "testonly".repeat(4);
        await db.connectToDB();
        const User = db.getLocalUserModel();
        [admin, customer, other] = await User.create(["admin", "user", "user"].map((role, index) => ({
            name: `Test account ${index}`, email: `account${index}@example.test`, role,
            password: "local-test-password", isPhoneVerified: true,
        })));
        await Promise.all([db.getLocalOrderModel(), db.getLocalProductModel(), db.getLocalPromotionModel(), db.getLocalSettingsModel()]
            .map((model) => model.init()));
        ({ server } = await import("../index.js"));
        if (!server.listening) await once(server, "listening");
        base = `http://127.0.0.1:${server.address().port}`;
        adminAuth = await login(admin);
        customerAuth = await login(customer);
    });
    beforeEach(async () => {
        await db.getLocalSettingsModel().deleteMany({});
        await db.getLocalSettingsModel().create({ taxAmount: 20, shippingFee: 150, shippingMethod: "standard" });
    });
    after(async () => {
        sockets.forEach((client) => client.close());
        if (getIO()) await new Promise((resolve) => getIO().close(resolve));
        if (db.getLocalUserModel()) await db.getLocalUserModel().db.close();
        await replica?.stop();
    });

    it("accepts guest contact enquiries once and restricts follow-up to admins", async () => {
        const path = "/contact-enquiries";
        const key = randomUUID();
        const body = { name: "Test sender", email: "sender@example.test", subject: "Delivery question", message: "Can I change my delivery address?" };
        assert.equal((await request(path, { method: "POST", body: { ...body, email: "invalid" } })).status, 400);
        const submissions = await Promise.all([1, 2].map(() => request(path, { method: "POST", body, key })));
        assert.deepEqual(submissions.map(result => result.status).sort(), [200, 201]);
        assert.ok(submissions.every(result => Object.keys(result.body).join() === "success"));
        assert.equal((await request(path, { method: "POST", body: { ...body, subject: "Different question" }, key })).status, 409);
        assert.equal((await request(path)).status, 401);
        assert.equal((await request(path, { cookie: customerAuth.cookie })).status, 401);

        const adminOptions = { cookie: adminAuth.cookie };
        const listing = await request(`${path}?status=new`, adminOptions);
        assert.equal(listing.status, 200);
        assert.equal(listing.body.entries.length, 1);
        assert.equal(listing.body.entries[0].message, body.message);

        const update = { method: "PATCH", body: { status: "resolved", expectedStatus: "new" } };
        assert.equal((await request(`${path}/${key}`, { ...update, cookie: customerAuth.cookie })).status, 401);
        assert.equal((await request(`${path}/${key}`, { ...update, ...adminOptions })).body.status, "resolved");
        assert.equal((await request(`${path}/${key}`, { ...update, ...adminOptions, body: { ...update.body, status: "in-progress" } })).status, 409);
        assert.equal((await request(`${path}?status=new`, adminOptions)).body.entries.length, 0);
        assert.equal((await request(`${path}?status=resolved`, adminOptions)).body.entries[0]._id, key);
    });

    it("rejects stale catalog balances and records replay-safe stock adjustments", async () => {
        const p = await product(10);
        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        assert.equal(placed.status, 201);
        const stale = await request(`/products/update/${p._id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ name: "Stale edit", stock: 10, revision: 0 }) } });
        assert.equal(stale.status, 409);
        assert.equal((await db.getLocalProductModel().findById(p._id)).stock, 9);
        const revision = (await db.getLocalProductModel().findById(p._id)).revision;
        const path = `/products/${p._id}/stock-adjustments`;
        const body = { delta: 4, expectedRevision: revision, reason: "Received four units" }, key = randomUUID();
        assert.equal((await request(path, { method: "POST", cookie: customerAuth.cookie, body })).status, 401);
        const results = await Promise.all([1, 2].map(() => request(path, { method: "POST", cookie: adminAuth.cookie, body, key })));
        assert.ok(results.every(result => result.status === 200));
        assert.equal((await db.getLocalProductModel().findById(p._id)).stock, 13);
        assert.equal((await request(path, { method: "POST", cookie: adminAuth.cookie, body: { ...body, delta: 5 }, key })).status, 409);
        assert.equal((await request(path, { method: "POST", cookie: adminAuth.cookie, body: { delta: -100, expectedRevision: revision + 1, reason: "Invalid correction" } })).status, 409);
        const { businessModels } = await import("../services/businessRecords.js");
        const movements = await businessModels().Movement.find({ product: p._id });
        assert.equal(movements.length, 2); assert.equal(movements.reduce((sum, row) => sum + row.delta, 0), 3);
    });

    it("archives ordered products without losing snapshots or the cancellation path", async () => {
        const p = await product(4);
        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        const renamed = await request(`/products/update/${p._id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ name: "New catalog name", revision: 1 }) } });
        assert.equal(renamed.status, 200);
        assert.equal((await request(`/products/delete/${p._id}`, { method: "DELETE", cookie: adminAuth.cookie })).status, 200);
        assert.equal((await request(`/products/get/${p._id}`)).status, 404);
        const history = await request(`/orders/${placed.body.order._id}`, { cookie: customerAuth.cookie });
        assert.equal(history.body.order.items[0].name, p.name);
        assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) })).status, 404);
        assert.equal((await request(`/orders/${placed.body.order._id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })).status, 200);
        assert.equal((await db.getLocalProductModel().findById(p._id)).stock, 4);
        assert.equal((await request("/products/archived", { cookie: customerAuth.cookie })).status, 401);
        const archivedList = await request("/products/archived", { cookie: adminAuth.cookie });
        assert.ok(archivedList.body.products.some(row => row._id === String(p._id)));
        assert.equal((await request(`/products/${p._id}/restore`, { method: "POST", cookie: adminAuth.cookie, body: {} })).status, 200);
    });

    it("preserves ordered variants and allows cancellation after variant deactivation", async () => {
        const p = await product(4); p.variants = [{ name: "Option", price: 20, stock: 4 }]; await p.save();
        const body = orderPayload(p, { items: [{ product: String(p._id), variantId: String(p.variants[0]._id), quantity: 1 }] });
        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body });
        assert.equal((await request(`/products/update/${p._id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ variants: [], revision: 1 }) } })).status, 409);
        const variant = (await db.getLocalProductModel().findById(p._id)).variants[0].toObject();
        assert.equal((await request(`/products/update/${p._id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ variants: [{ ...variant, active: false }], revision: 1 }) } })).status, 200);
        assert.equal((await request(`/orders/${placed.body.order._id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })).status, 200);
        assert.equal((await db.getLocalProductModel().findById(p._id)).variants[0].stock, 4);
    });

    it("rounds posted unit prices consistently and records initial paid-order metadata", async () => {
        const p = await product(5); p.price = 0.335; await p.save();
        const result = await request("/orders/place-order", { method: "POST", cookie: adminAuth.cookie, body: orderPayload(p, { payment: { method: "COD", ispaid: true, reference: "cash-review-123" }, items: [{ product: String(p._id), quantity: 3 }] }) });
        assert.equal(result.status, 201);
        const order = result.body.order, line = order.items[0];
        assert.equal(line.price, 0.34); assert.equal(line.totalAmount, 1.02); assert.equal(order.currency, "PKR");
        assert.equal(order.payment.paidAmount, order.grandTotal); assert.equal(order.payment.recordedBy, String(admin._id));
        assert.ok(order.payment.paidAt); assert.equal(order.payment.reference, "cash-review-123");
        assert.equal(order.originalGrandTotal, order.grandTotal);
        assert.equal((await request(`/orders/payment/${order._id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { ispaid: true, reference: "different-reference" } })).status, 409);
        assert.ok(order.history.some(event => event.action === "payment_recorded"));
    });

    it("commits encrypted notification intent with an order and rolls back if the outbox fails", async () => {
        const { businessModels } = await import("../services/businessRecords.js");
        const { Outbox } = businessModels();
        const p = await product(3);
        const result = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        const queued = await Outbox.findOne({ sourceId: result.body.order._id }).select("+encryptedPayload");
        assert.equal(queued.status, "pending"); assert.match(queued.encryptedPayload, /^v2:/); assert.ok(!queued.encryptedPayload.includes("00000000000"));
        const safe = await request("/business/notifications", { cookie: adminAuth.cookie });
        assert.equal(safe.status, 200); assert.ok(safe.body.events.every(event => !event.encryptedPayload));
        assert.equal((await request("/business/notifications", { cookie: customerAuth.cookie })).status, 401);
        const create = Outbox.create;
        try {
            Outbox.create = async () => { throw new Error("Synthetic outbox failure"); };
            const failed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
            assert.equal(failed.status, 500); assert.equal((await db.getLocalProductModel().findById(p._id)).stock, 2);
        } finally { Outbox.create = create; }
    });

    it("leases outbox work once and requires confirmed recovery for uncertain sends", async () => {
        const { businessModels } = await import("../services/businessRecords.js");
        const { processNotificationOutbox, manageNotification } = await import("../services/notificationOutbox.js");
        const { Outbox } = businessModels(); await Outbox.deleteMany({});
        const p = await product();
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        let calls = 0;
        const sender = async () => { calls++; await new Promise(resolve => setTimeout(resolve, 15)); return { status: "accepted", messageId: "synthetic-accepted" }; };
        await Promise.all([1, 2].map(() => processNotificationOutbox({ sender })));
        assert.equal(calls, 1); assert.equal((await Outbox.findOne({ sourceId: created.body.order._id })).status, "accepted");
        const next = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        await processNotificationOutbox({ sender: async () => { calls++; throw new Error("Response lost"); } });
        const unknown = await Outbox.findOne({ sourceId: next.body.order._id }); assert.equal(unknown.status, "unknown");
        await assert.rejects(manageNotification(unknown._id, admin, { action: "retry", reason: "Blind retry" }), error => error.statusCode === 409);
        await manageNotification(unknown._id, admin, { action: "confirm_not_sent", reference: "provider-case-1", reason: "Provider confirmed no acceptance" });
        await manageNotification(unknown._id, admin, { action: "retry", reason: "Safe resend after confirmation" });
        await processNotificationOutbox({ sender }); assert.equal((await Outbox.findById(unknown._id)).status, "accepted");
        assert.equal(calls, 3);
        const expired = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(p) });
        await Outbox.updateOne({ sourceId: expired.body.order._id }, { $set: { status: "processing", leaseUntil: new Date(0) } });
        await processNotificationOutbox({ sender }); assert.equal(calls, 3);
        assert.equal((await Outbox.findOne({ sourceId: expired.body.order._id })).status, "unknown");
    });

    it("enforces prescription decisions, expected state and audited reopening", async () => {
        const rx = await db.getLocalPrescriptionModel().create({ userId: customer._id, name: "Review", phone: "00000000000", address: { lat: 0, lng: 0 }, image: "/test", imagekitFileId: "test" });
        const path = `/prescriptions/${rx._id}/status`;
        const decide = body => request(path, { method: "PUT", cookie: adminAuth.cookie, body });
        assert.equal((await decide({ status: "completed" })).status, 409);
        assert.equal((await decide({ status: "processing", expectedStatus: "pending" })).status, 200);
        assert.equal((await decide({ status: "rejected", expectedStatus: "pending" })).status, 409);
        assert.equal((await decide({ status: "completed", expectedStatus: "processing" })).status, 200);
        assert.equal((await decide({ status: "pending" })).status, 409);
        assert.equal((await decide({ status: "pending", action: "reopen" })).status, 400);
        assert.equal((await decide({ status: "pending", action: "reopen", expectedStatus: "completed", reason: "New evidence supplied" })).status, 200);
        const stored = await db.getLocalPrescriptionModel().findById(rx._id);
        assert.equal(stored.history.length, 3); assert.equal(String(stored.history[2].actor), String(admin._id));
        assert.equal(stored.history[2].reason, "New evidence supplied");
    });

    it("rejects one of two independent stock corrections based on the same revision", async () => {
        const p = await product(5);
        const body = { delta: 2, expectedRevision: 0, reason: "Independent receipt" };
        const results = await Promise.all([1, 2].map(() => request(`/products/${p._id}/stock-adjustments`, { method: "POST", cookie: adminAuth.cookie, body })));
        assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
        assert.equal((await db.getLocalProductModel().findById(p._id)).stock, 7);
    });

    it("plans and resumes legacy observations without inventing past payments or sending notifications", async () => {
        const { migrateBusinessRecords } = await import("../services/businessMigration.js");
        const { businessModels } = await import("../services/businessRecords.js");
        const p = await product(5);
        const old = await db.getLocalOrderModel().create({ userId: customer._id, ...orderPayload(p), items: [{ product: p._id, quantity: 1, price: 100, totalAmount: 100 }], grandTotal: 100, payment: { method: "COD", ispaid: true } });
        const beforeTime = old.updatedAt.getTime();
        const beforeOutbox = await businessModels().Outbox.countDocuments();
        const plan = await migrateBusinessRecords();
        assert.ok(plan.orders >= 1); assert.equal((await db.getLocalOrderModel().findById(old._id)).businessMigrationVersion, undefined);
        await migrateBusinessRecords({ apply: true });
        const migrated = await db.getLocalOrderModel().findById(old._id);
        assert.equal(migrated.items[0].name, p.name); assert.equal(migrated.items[0].snapshotSource, "legacy_catalog");
        assert.equal(migrated.legacyPaymentProvenanceUnknown, true); assert.equal(migrated.payment.paidAt, undefined);
        assert.equal(migrated.updatedAt.getTime(), beforeTime);
        assert.equal(await businessModels().Outbox.countDocuments(), beforeOutbox);
        assert.equal(await businessModels().Movement.countDocuments({ key: `baseline:${p._id}` }), 1);
        const second = await migrateBusinessRecords({ apply: true }); assert.equal(second.orders, 0); assert.equal(second.products, 0);
        assert.equal(await businessModels().Event.countDocuments({ key: `legacy-order:${old._id}` }), 1);
    });

    it("filters and sorts catalog products before pagination with honest facets and review averages", async () => {
        const prefix = `Catalog ${randomUUID()}`;
        const root = await db.getLocalCategoryModel().create({ name: `Root ${randomUUID()}` });
        const child = await db.getLocalCategoryModel().create({ name: `Child ${randomUUID()}`, parentId: root._id });
        const [vendorA, vendorB] = await db.getLocalVendorModel().create([{ name: `Supplier A ${randomUUID()}` }, { name: `Supplier B ${randomUUID()}` }]);
        const Product = db.getLocalProductModel();
        const [a, b, c] = await Product.create([
            { name: `${prefix} A`, price: 100, stock: 5, lowStock: 1, category: child._id, brand: "Alpha", vendor: vendorA._id, sold: 2 },
            { name: `${prefix} B`, price: 200, stock: 0, lowStock: 1, category: root._id, brand: "Beta", vendor: vendorB._id, sold: 8 },
            { name: `${prefix} C`, price: 300, stock: 4, lowStock: 1, category: root._id, brand: "Alpha", vendor: vendorA._id, sold: 20 },
        ]);
        await Product.create({ name: `${prefix} Archived`, price: 10, stock: 10, lowStock: 1, category: root._id, isArchived: true });
        await db.getLocalReviewModel().create([{ product: a._id, user: customer._id, name: "Synthetic", rating: 5, comment: "Good" }, { product: a._id, user: other._id, name: "Synthetic", rating: 3, comment: "Okay" }, { product: b._id, user: customer._id, name: "Synthetic", rating: 5, comment: "Good" }]);
        const base = new URLSearchParams({ search: prefix, category: String(root._id), facets: "true" });
        const get = async extras => { const q = new URLSearchParams(base); for (const [key, value] of Object.entries(extras || {})) q.set(key, value); return request(`/products/all?${q}`); };
        const page = await get({ sort: "price_desc", limit: "1", page: "2" });
        assert.equal(page.status, 200); assert.equal(page.body.totalProducts, 3); assert.equal(page.body.totalPages, 3); assert.equal(page.body.products[0]._id, String(b._id));
        assert.equal((await get({ brand: "Alpha" })).body.totalProducts, 2);
        assert.equal((await get({ vendor: String(vendorB._id) })).body.products[0]._id, String(b._id));
        assert.equal((await get({ availability: "in_stock" })).body.totalProducts, 2);
        assert.equal((await get({ availability: "out_of_stock" })).body.products[0]._id, String(b._id));
        assert.equal((await get({ minRating: "4" })).body.totalProducts, 2);
        assert.equal((await get({ sort: "rating" })).body.products[0]._id, String(b._id));
        assert.equal((await get({ sort: "bestselling" })).body.products[0]._id, String(c._id));
        const zero = await get({ brand: "Alpha", vendor: String(vendorB._id) });
        assert.equal(zero.body.totalProducts, 0); assert.equal(zero.body.totalPages, 0);
        assert.ok(zero.body.facets.vendors.some(v => v.value === String(vendorB._id) && v.label === vendorB.name));
        const category = page.body.facets.categories.find(option => option.value === String(root._id)); assert.equal(category.count, 3);
        const multi = new URLSearchParams(base); multi.append("brand", "Alpha"); multi.append("brand", "Beta"); multi.append("vendor", String(vendorA._id)); multi.append("vendor", String(vendorB._id));
        assert.equal((await request(`/products/all?${multi}`)).body.totalProducts, 3);
    });

    it("matches real variant prices, shared stock and active discounts without range false positives", async () => {
        const p = await product(5); p.variants = [{ name: "Small", sku: `SKU-${randomUUID()}`, price: 100, stock: 0 }, { name: "Large", price: 300, stock: 5 }, { name: "Inactive", price: 200, stock: 50, active: false }]; await p.save();
        const search = new URLSearchParams({ search: p.name });
        const get = async extras => { const q = new URLSearchParams(search); Object.entries(extras || {}).forEach(([k, v]) => q.set(k, v)); return request(`/products/all?${q}`); };
        assert.equal((await get({ minPrice: "150", maxPrice: "250" })).body.totalProducts, 0);
        assert.equal((await get({ maxPrice: "120", availability: "in_stock" })).body.totalProducts, 0);
        assert.equal((await get({ minPrice: "290", maxPrice: "310", availability: "in_stock" })).body.totalProducts, 1);
        const skuQuery = new URLSearchParams({ search: p.variants[0].sku }); assert.equal((await request(`/products/all?${skuQuery}`)).body.products[0]._id, String(p._id));
        await db.getLocalPromotionModel().create({ title: "Synthetic half price", type: "OFFER", discountType: "PERCENTAGE", discountValue: 50, startTime: new Date(Date.now() - 60000), endTime: new Date(Date.now() + 60000), status: "ACTIVE", products: [p._id] });
        const discounted = await get({ minPrice: "145", maxPrice: "155", availability: "in_stock", onSale: "true" });
        assert.equal(discounted.body.totalProducts, 1); assert.equal(discounted.body.products[0].effectivePrice, 50); assert.equal(discounted.body.products[0].effectiveMaxPrice, 150);
        assert.equal((await get({ maxPrice: "60", availability: "in_stock" })).body.totalProducts, 0);
        await db.getLocalPromotionModel().updateOne({ products: p._id }, { $set: { status: "CANCELLED" } });
        assert.equal((await get({ onSale: "true" })).body.totalProducts, 0);
        const { getEffectivePrice } = await import("../utils/promotionHelper.js");
        assert.equal((await getEffectivePrice(p._id, 300)).price, 300);
        const shared = await product(3); shared.variants = [{ name: "Shared A", price: 75, stock: 0 }, { name: "Shared B", price: 95, stock: 0 }]; await shared.save();
        const q = new URLSearchParams({ search: shared.name, availability: "in_stock", minPrice: "70", maxPrice: "80" }); assert.equal((await request(`/products/all?${q}`)).body.totalProducts, 1);
    });

    it("recommends in-stock related products and bundles supported by distinct delivered buyers", async () => {
        const anchor = await product();
        const Product = db.getLocalProductModel();
        const Order = db.getLocalOrderModel();
        const medical = await db.getLocalCategoryModel().create({ name: "Test medicines" });
        const otherCategory = await db.getLocalCategoryModel().create({ name: "Test delivery accessories" });
        const [related, companion, repeatBuyerOnly, soldOut, archived, restricted, medicine] = await Product.create([
            { name: "Related" }, { name: "Companion", category: otherCategory._id },
            { name: "Repeat buyer only", category: otherCategory._id }, { name: "Sold out", stock: 0 },
            { name: "Archived", isArchived: true }, { name: "Restricted" },
            { name: "Medication", category: medical._id },
        ].map(fields => ({ category: anchor.category, stock: 10, lowStock: 2, price: 100, ...fields })));
        await Product.collection.updateOne({ _id: restricted._id }, { $set: { requiresPrescription: true } });
        const order = (buyer, products, fields = {}) => ({
            userId: buyer._id, status: "delivered", createdAt: new Date(),
            items: [anchor, ...products].map(item => ({ product: item._id, quantity: 1 })),
            ...fields,
        });
        const buyers = [admin, customer, other];
        await Order.collection.insertMany([
            ...buyers.map(buyer => order(buyer, [companion, companion, soldOut, archived, restricted, medicine])),
            ...buyers.map(buyer => order(buyer, [repeatBuyerOnly], { status: "cancelled" })),
            ...buyers.map(buyer => order(buyer, [], { items: [
                { product: anchor._id, status: "cancelled", quantity: 1 },
                { product: repeatBuyerOnly._id, quantity: 1 },
            ] })),
            ...buyers.map(buyer => order(buyer, [repeatBuyerOnly], { prescriptionId: anchor._id })),
            ...buyers.map(() => order(customer, [repeatBuyerOnly])),
        ]);
        try {
            const path = id => `/products/${id}/recommendations`;
            const result = await request(path(anchor._id));
            assert.equal(result.status, 200);
            assert.deepEqual(result.body.boughtTogether.map(item => item._id), [String(companion._id)]);
            assert.deepEqual(result.body.related.map(item => item._id), [String(related._id)]);
            assert.ok(result.body.boughtTogether.every(item => !("userId" in item || "buyers" in item || "items" in item)));
            assert.deepEqual((await request(path(medicine._id))).body, { boughtTogether: [], related: [] });
            assert.equal((await request(path("invalid"))).status, 400);
        } finally {
            await Order.deleteMany({ "items.product": anchor._id });
            await Product.deleteMany({ _id: { $in: [anchor, related, companion, repeatBuyerOnly, soldOut, archived, restricted, medicine].map(item => item._id) } });
            await db.getLocalCategoryModel().deleteMany({ _id: { $in: [anchor.category, medical._id, otherCategory._id] } });
        }
    });

    it("searches and filters the paginated admin product list across the catalog", async () => {
        const name = `Admin catalog ${randomUUID()}`;
        const Category = db.getLocalCategoryModel();
        const root = await Category.create({ name: `${name} root` });
        const child = await Category.create({ name: `${name} child`, parentId: root._id });
        const Product = db.getLocalProductModel();
        const common = { category: child._id, price: 25, lowStock: 5 };
        const [withoutPhoto, withGallery, archived] = await Product.create([
            { ...common, name: `${name} A`, stock: 5, image: "  " },
            { ...common, name: `${name} B`, stock: 0, image: "", images: [{ url: "https://example.test/b.webp", fileId: "gallery-b", filePath: "/b.webp" }],
                variants: [{ name: "Variant", sku: `${name}-variant`, price: 25 }] },
            { ...common, name: `${name} C`, stock: 8, image: "/c.webp", isArchived: true },
        ]);
        await Product.collection.updateOne({ _id: withoutPhoto._id }, { $set: { sku: `${name}.root` } });
        await Product.collection.updateOne({ _id: withoutPhoto._id }, { $unset: { lowStock: "" } });

        const params = new URLSearchParams({ search: name, category: String(root._id) });
        const path = `/products/admin?${params}`;
        assert.notEqual((await request(path)).status, 200);
        assert.notEqual((await request(path, { cookie: customerAuth.cookie })).status, 200);
        const get = extras => {
            const query = new URLSearchParams(params);
            for (const [key, value] of Object.entries(extras)) query.set(key, value);
            return request(`/products/admin?${query}`, { cookie: adminAuth.cookie });
        };
        const paged = await get({ limit: "1", page: "2" });
        assert.equal(paged.status, 200);
        assert.equal(paged.body.totalProducts, 2);
        assert.equal(paged.body.totalPages, 2);
        assert.equal(paged.body.products.length, 1);
        assert.equal(paged.body.products[0].category.name, child.name);
        const bySku = await get({ search: `${name}.root`, stock: "low_stock", image: "without_image" });
        assert.deepEqual(bySku.body.products.map(p => p._id), [String(withoutPhoto._id)]);
        const byVariant = await get({ search: `${name}-variant`, image: "with_image", stock: "out_of_stock" });
        assert.deepEqual(byVariant.body.products.map(p => p._id), [String(withGallery._id)]);
        assert.deepEqual((await get({ archived: "1", image: "with_image" })).body.products.map(p => p._id), [String(archived._id)]);
        assert.equal((await get({ image: "unknown" })).status, 400);
        assert.equal((await get({ limit: "101" })).status, 400);
        await Product.collection.updateOne({ _id: withGallery._id }, { $set: { requiresPrescription: false } });
        const needsReview = await get({ prescriptionReview: "1", summary: "true" });
        assert.deepEqual(needsReview.body.products.map(p => p._id), [String(withoutPhoto._id)]);
        assert.equal((await get({ prescriptionReview: "invalid" })).status, 400);
    });

    it("ranks admin search before pagination and returns only the fields needed by the product list", async () => {
        const category = await db.getLocalCategoryModel().create({ name: "Ranked admin search fixtures" });
        const Product = db.getLocalProductModel();
        const common = { category: category._id, price: 150, stock: 3, lowStock: 1,
            description: "<p>Details for the editor</p>", researchSources: ["admin fixture"] };
        const [exact, full, typo, partial, otherSize] = await Product.create([
            { ...common, name: "Crispol 70g Crunchy" },
            { ...common, name: "Crunchy Crispol 70 g Variety", image: "  ",
                images: [{ filePath: "/test.webp", url: "https://example.test/test.webp", fileId: "admin-photo" }],
                variants: [{ name: "One", sku: "ADM-PACK-0070", price: 180 }, { name: "Two", sku: "ADM-PACK-OTHER", price: 230 },
                    { name: "Archived variant", sku: "ADM-PACK-OLD", price: 10, active: false }] },
            { ...common, name: "Cripsol 70g Crunchy Variety" },
            { ...common, name: "Crispol 70g Flamin" },
            { ...common, name: "Crispol 100g Crunchy" },
        ]);
        const get = (search, params = {}) => request("/products/admin?" + new URLSearchParams({
            category: String(category._id), summary: "true", search, ...params,
        }), { cookie: adminAuth.cookie });
        const ranking = await get("Crispol 70g Crunchy", { limit: "1", page: "2", stock: "in_stock" });
        assert.equal(ranking.status, 200, JSON.stringify(ranking.body));
        assert.equal(ranking.body.totalProducts, 4);
        assert.equal(ranking.body.products[0]._id, String(full._id));
        assert.deepEqual((await get("Crispol 70g Crunchy")).body.products.map(p => p._id), [exact, full, typo, partial].map(p => String(p._id)));
        assert.deepEqual((await get("Crispol 100g Crunchy")).body.products.map(p => p._id), [String(otherSize._id)]);
        assert.ok((await get("Crispoz 70g")).body.products.some(p => p._id === String(exact._id)));

        const bySku = await get("ADM-PACK-0070", { image: "with_image" });
        const card = bySku.body.products[0];
        assert.equal(card._id, String(full._id));
        assert.equal(card.sku, "ADM-PACK-0070");
        assert.equal(card.image, "https://example.test/test.webp");
        assert.deepEqual(card.priceRange, { min: 180, max: 230 });
        assert.deepEqual(Object.keys(card).sort(), ["_id", "name", "sku", "category", "priceRange", "stock", "lowStock", "image"].sort());
        assert.equal((await get("ADM-PACK-OLD")).body.products[0].sku, "ADM-PACK-OLD");
        const [wholeDose] = await Product.create([
            { ...common, name: "Search fixture 5mg" },
            { ...common, name: "Search fixture 2.5mg" },
        ]);
        assert.deepEqual((await get("Search fixture 5mg")).body.products.map(p => p._id), [String(wholeDose._id)]);
        assert.equal((await get("Crispol", { summary: "invalid" })).status, 400);
        assert.equal((await get("Crispol\u0000 70g")).status, 400);
    });

    it("matches digit-led brands across compact, spaced and hyphenated spellings", async () => {
        const category = await db.getLocalCategoryModel().create({ name: "Digit-led search brand fixtures" });
        const Product = db.getLocalProductModel();
        const fields = { category: category._id, price: 100, stock: 5, lowStock: 1 };
        const [exact, spaced, hyphen, zero, sameSize] = await Product.create([
            { ...fields, name: "7UP" },
            { ...fields, name: "7 UP 345 ml" },
            { ...fields, name: "7-UP 500 ml" },
            { ...fields, name: "7UP Zero 345 ml" },
            { ...fields, name: "Lemon Soda 345 ml", brand: "7UP" },
            { ...fields, name: "17UP 345 ml" },
        ]);
        const search = (route, term) => request("/products/" + route + "?" + new URLSearchParams({
            search: term, category: String(category._id),
        }), { cookie: route === "admin" ? adminAuth.cookie : undefined });
        for (const route of ["admin", "storefront"]) {
            for (const term of ["7 up", "7up", "7-up"]) {
                const results = await search(route, term);
                assert.equal(results.status, 200, JSON.stringify(results.body));
                assert.equal(results.body.products[0]?._id, String(exact._id));
                assert.deepEqual(new Set(results.body.products.map(p => p._id)),
                    new Set([exact, spaced, hyphen, zero, sameSize].map(p => String(p._id))));
            }
            const bySize = await search(route, "7 up 345ml");
            assert.deepEqual(new Set(bySize.body.products.map(p => p._id)), new Set([spaced, zero, sameSize].map(p => String(p._id))));
            assert.deepEqual((await search(route, "7up 500 ml")).body.products.map(p => p._id), [String(hyphen._id)]);
        }
    });

    it("ranks storefront words, spelling edits and partials before pagination with compact cards", async () => {
        const Category = db.getLocalCategoryModel();
        const category = await Category.create({ name: "Search package fixtures" });
        const Product = db.getLocalProductModel();
        const fields = { category: category._id, price: 150, stock: 4, lowStock: 1,
            description: "<p>Long product details for the detail page.</p>", researchSources: ["internal fixture"],
            images: [{ url: "https://example.test/pack.webp", fileId: "pack", filePath: "/pack.webp" }] };
        const [exact, full, typo, partial, otherSize, archived] = await Product.create([
            { ...fields, name: "Cheetos 70g Crunchy" },
            { ...fields, name: "Crunchy Cheetos 70 g Extra", variants: [{ name: "One", sku: "Z-FIX-702", price: 150, stock: 4 }, { name: "Two", price: 300, stock: 0 }] },
            { ...fields, name: "Cheetoz 70g Crunchy Fresh" },
            { ...fields, name: "Cheetos 70 g Flamin" },
            { ...fields, name: "Cheetos 100g Crunchy" },
            { ...fields, name: "Cheetos 70g Crunchy Archive", isArchived: true },
        ]);
        await Product.collection.updateOne({ _id: exact._id }, { $set: { requiresPrescription: true } });
        const query = (search, params = {}) => request("/products/storefront?" + new URLSearchParams({ search, ...params }));
        const result = await query("Cheetos 70g Crunchy", { limit: "1", page: "2", facets: "true" });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.equal(result.body.totalProducts, 4);
        assert.equal(result.body.products[0]._id, String(full._id));
        assert.equal(result.body.facets.categories.find(item => item.value === String(category._id)).count, 4);
        assert.equal(result.body.products[0].effectiveMaxPrice, 300);
        assert.equal(result.body.products[0].hasOptions, true);
        assert.equal(result.body.products[0].inStock, true);
        assert.equal(result.body.products[0].stock, undefined);
        assert.equal((await query("Cheetos 70g Crunchy", { page: "1" })).body.products[0].requiresPrescription, true);
        assert.deepEqual((await query("Cheetos 70g Crunchy")).body.products.map(item => item._id), [exact, full, typo, partial].map(p => String(p._id)));
        assert.ok((await query("Cheetoz")).body.products.some(p => p._id === String(exact._id)));
        assert.ok((await query("Cheeots")).body.products.some(p => p._id === String(exact._id)));
        assert.deepEqual((await query("Z-FIX-702")).body.products.map(p => p._id), [String(full._id)]);
        assert.equal((await query("Cheetos 10g")).body.totalProducts, 0);
        assert.equal((await query("Cheetos 70g", { category: String(category._id), availability: "out_of_stock" })).body.totalProducts, 0);
        assert.equal((await query("Cheetos", { limit: "49" })).status, 400);
        assert.equal((await query("Cheetos\u0000 70g")).status, 400);
        const hints = await query("Cheetos 70g Crunchy", { suggestions: "true", limit: "1", page: "2" });
        assert.equal(hints.status, 200, JSON.stringify(hints.body));
        assert.equal(hints.body.totalProducts, 4);
        assert.deepEqual(hints.body.products.map(p => p._id), [String(full._id)]);
        assert.deepEqual(Object.keys(hints.body.products[0]).sort(),
            ["_id", "name", "regularPrice", "effectivePrice", "effectiveMaxPrice", "inStock", "image", "slug"].sort());
        assert.equal(hints.body.products[0].effectiveMaxPrice, 300);
        assert.ok([otherSize, archived].every(p => !result.body.products.some(item => item._id === String(p._id))));
        const card = (await query("Cheetos 70g Crunchy", { limit: "1" })).body.products[0];
        assert.equal(card.image, "https://example.test/pack.webp");
        assert.equal(card.stock, 4);
        assert.deepEqual(Object.keys(card).sort(), ["_id", "name", "price", "regularPrice", "effectivePrice", "effectiveMaxPrice",
            "averageRating", "reviewCount", "category", "requiresPrescription", "inStock", "hasOptions", "stock", "image", "slug"].sort());
    });

    it("exports active medicine names and searches them with exact matches first", async () => {
        const Category = db.getLocalCategoryModel();
        const Product = db.getLocalProductModel();
        const lookup = (q, suffix = "") => request("/medicine-directory?q=" + encodeURIComponent(q) + suffix);
        const exportPath = "/medicine-directory/export";
        assert.equal((await lookup("directory fixture")).status, 503);
        assert.equal((await request(exportPath)).status, 503);
        assert.equal((await request(exportPath + "?category=food")).status, 400);
        assert.deepEqual((await lookup("z")).body, { medicines: [] });

        const root = await Category.create({ name: "Medicine" });
        const child = await Category.create({ name: "Directory test subcategory", parentId: root._id });
        const grandchild = await Category.create({ name: "Directory test leaf", parentId: child._id });
        const hidden = await Category.create({ name: "Directory hidden branch", parentId: root._id, isActive: false });
        const hiddenChild = await Category.create({ name: "Directory hidden descendant", parentId: hidden._id });
        const unrelated = await Category.create({ name: "Directory personal care" });
        const add = (name, category, extra = {}) => Product.create({
            name, category: category._id, price: 100, stock: 0, lowStock: 2, ...extra,
        });
        const [contains, prefix, exact] = await Promise.all([
            add("Generic Directory Fixture 5 mg", grandchild),
            add("Directory Fixture 5mg capsules", child),
            add("Directory Fixture 5 mg", root),
            add("Directory Fixture 5 mg (hidden)", hiddenChild),
            add("Directory Fixture 5 mg (outside medicine)", unrelated),
            add("Directory Fixture 5 mg (archived)", child, { isArchived: true }),
            add("Directory Fixture 25 mg", child),
            add("Directory Fixture 0.5 mg", child),
        ]);
        const expected = [exact, prefix, contains].map(item => item.name);
        const all = await request(exportPath);
        assert.equal(all.status, 200);
        assert.deepEqual(all.body, { medicines: [
            "Directory Fixture 0.5 mg",
            "Directory Fixture 25 mg",
            "Directory Fixture 5 mg",
            "Directory Fixture 5mg capsules",
            "Generic Directory Fixture 5 mg",
        ] });
        const result = await lookup("directory fixture 5mg");
        assert.equal(result.status, 200);
        assert.deepEqual(result.body, { medicines: expected });
        assert.deepEqual((await lookup("5 mg")).body.medicines.sort(), [...expected].sort());
        assert.deepEqual((await lookup("directory fixture 5mg", "&limit=2")).body.medicines, expected.slice(0, 2));
        assert.deepEqual((await lookup("fixture [")).body, { medicines: [] });
        assert.equal((await lookup("directory fixture", "&category=directory-personal-care")).status, 400);
        assert.equal((await lookup("directory fixture", "&limit=16")).status, 400);
        assert.equal((await lookup("directory fixture", "&q=duplicate")).status, 400);
        assert.equal((await lookup("a".repeat(81))).status, 400);
    });

    it("serves category slugs with stable IDs, browsable descendants and indexable catalog pages", async () => {
        const Category = db.getLocalCategoryModel();
        const Product = db.getLocalProductModel();
        const root = await Category.create({ name: "Test Café & Snacks" });
        const child = await Category.create({ name: "Test Cold Drinks", parentId: root._id });
        const empty = await Category.create({ name: "Test Empty Branch", parentId: root._id });
        const inactive = await Category.create({ name: "Test Hidden Branch", parentId: root._id, isActive: false });
        assert.equal(root.slug, "test-cafe-snacks");
        assert.equal(child.slug, "test-cold-drinks");
        const item = await Product.create({ name: "Test Category SEO Item", category: child._id, price: 40, stock: 5, lowStock: 1 });
        await Product.create({ name: "Test Category Archived Item", category: child._id, price: 40, stock: 1, lowStock: 1, isArchived: true });
        const bySlug = await request("/categories/page/" + child.slug);
        assert.equal(bySlug.status, 200);
        assert.deepEqual(bySlug.body.ancestors.map(node => node.slug), [root.slug]);
        assert.equal(bySlug.body.listing, undefined);
        const byId = await request("/categories/page/" + root._id + "?view=seo");
        assert.equal(byId.status, 200);
        assert.equal(byId.body.category.slug, root.slug);
        const menu = await db.getLocalMenuModel().create({
            title: "Test category link",
            type: "CATEGORY",
            link: "/products?category=" + child._id,
        });
        assert.equal((await request("/menus")).body.menus.find(entry => entry._id === String(menu._id)).link,
            "/categories/" + child.slug);
        assert.deepEqual(byId.body.children.map(node => node.slug).sort(), [child.slug, empty.slug].sort());
        assert.deepEqual(byId.body.listing.products.map(row => row.slug), [item.slug]);
        const seo = await request("/categories/seo-links");
        const publicEntries = seo.body.categories.filter(row => [root.slug, child.slug, empty.slug, inactive.slug].includes(row.slug));
        assert.deepEqual(publicEntries.map(({ slug, count }) => ({ slug, count })).sort((a,b) => a.slug.localeCompare(b.slug)),
            [root.slug, child.slug].sort().map(slug => ({ slug, count: 1 })));
        assert.equal((await request("/categories/page/" + inactive.slug)).status, 404);
        await Category.updateOne({ _id: root._id }, { $set: { name: "Revised Test Cafe", slug: "new-test-slug" } });
        assert.equal((await Category.findById(root._id)).slug, "test-cafe-snacks");
        await Category.updateOne({ _id: root._id }, { $set: { isActive: false } });
        assert.equal((await request("/categories/page/" + child.slug)).status, 404);
        await menu.deleteOne();
    });

    it("resolves stable product slugs with legacy IDs and publishes compact SEO links", async () => {
        const Product = db.getLocalProductModel();
        const Category = db.getLocalCategoryModel();
        const category = await Category.create({ name: "URL checks " + randomUUID() });
        const name = "Vincé SPF 60+";
        const first = await Product.create({ name, category: category._id, price: 100, stock: 5, lowStock: 1 });
        const collision = await Product.create({ name, category: category._id, price: 120, stock: 3, lowStock: 1 });
        assert.equal(first.slug, "vince-spf-60-plus");
        assert.equal(collision.slug, first.slug + "-" + collision._id);

        const bySlug = await request("/products/get/" + first.slug + "?view=detail");
        const byId = await request("/products/get/" + first._id + "?view=detail");
        assert.equal(bySlug.status, 200);
        assert.deepEqual(bySlug.body.product, byId.body.product);
        const seo = await request("/products/seo-links?limit=2");
        assert.equal(seo.status, 200);
        assert.deepEqual(Object.keys(seo.body.products[0]).sort(), ["_id", "name", "slug", "updatedAt"]);
        assert.equal((await request("/products/seo-links?limit=501")).status, 400);
        first.slug = "different-link";
        first.name = "Updated product title";
        await first.save();
        assert.equal((await Product.findById(first._id)).slug, "vince-spf-60-plus");
        await Product.updateOne({ _id: first._id }, { $set: { isArchived: true } });
        assert.equal((await request("/products/get/" + first.slug + "?view=detail")).status, 404);
        assert.equal((await request("/products/get/" + first._id + "?view=detail")).status, 404);
    });

    it("keeps retired medicine URLs bound to their product after shortening the slug", async () => {
        const { planMedicineSlugCleanup } = await import("../services/medicineSlugCleanup.js");
        const Product = db.getLocalProductModel();
        const item = await product();
        const slug = item.slug;
        const previous = slug + "-med-xls-f0123456789abcde";
        const candidate = { _id: item._id, slug: previous, packSize: "10 tablets" };
        assert.deepEqual(planMedicineSlugCleanup([candidate]), [{ _id: item._id, slug, previous }]);
        assert.equal(planMedicineSlugCleanup([{ slug }, candidate])[0].slug, slug + "-10-tablets");
        await Product.collection.updateOne({ _id: item._id }, { $set: { legacySlugs: [previous] } });
        const alias = await request("/products/get/" + previous + "?view=detail");
        const canonical = await request("/products/get/" + slug + "?view=detail");
        assert.equal(alias.status, 200);
        assert.equal(alias.body.redirectedFrom, previous);
        assert.deepEqual(alias.body.product, canonical.body.product);
        assert.ok(!Object.hasOwn((await request("/products/get/" + previous)).body.product, "legacySlugs"));
        const next = await Product.create({
            name: "Reserved slug fixture", slug: previous, category: item.category, price: 1, stock: 0, lowStock: 0,
        });
        assert.notEqual(next.slug, previous);
        await Product.updateOne({ _id: item._id }, { $set: { isArchived: true } });
        assert.equal((await request("/products/get/" + previous + "?view=detail")).status, 404);
    });

    it("resolves former cosmetics and medical-device slugs to their clean product URL", async () => {
        const { planImportedProductSlugCleanup } = await import("../services/importedProductSlugCleanup.js");
        const Product = db.getLocalProductModel();
        for (const type of ["cos", "meddev"]) {
            const sample = await product();
            const previous = sample.slug + "-" + type + "-xls-f0123456789abcde";
            const [change] = planImportedProductSlugCleanup([{ _id: sample._id, slug: previous }]);
            assert.deepEqual(change, { _id: sample._id, previous, slug: sample.slug });
            await Product.collection.updateOne({ _id: sample._id }, { $addToSet: { legacySlugs: previous } });
            const alias = await request("/products/get/" + previous + "?view=detail");
            assert.equal(alias.status, 200);
            assert.equal(alias.body.redirectedFrom, previous);
            assert.equal(alias.body.product._id, String(sample._id));
            assert.equal(alias.body.product.slug, sample.slug);
            assert.ok(!Object.hasOwn(alias.body.product, "legacySlugs"));
            const newSlug = "fixture-" + type + "-item-" + type + "-xls-0123456789abcdef";
            const created = await Product.create({ name: "Slug fixture " + type, slug: newSlug, category: sample.category, price: 1, stock: 0, lowStock: 0 });
            assert.equal(created.slug, "fixture-" + type + "-item");
        }
    });

    it("filters and sorts the full collection before paginating without treating unknown prescription status as OTC", async () => {
        const Category = db.getLocalCategoryModel();
        const Product = db.getLocalProductModel();
        const Collection = db.getLocalProductCollectionModel();
        const Promotion = db.getLocalPromotionModel();
        const [care, outside] = await Promise.all([
            Category.create({ name: "Collection test everyday care" }),
            Category.create({ name: "Collection test excluded category" }),
        ]);
        const specialty = await Category.create({ name: "Collection test specialty care", parentId: care._id });
        const fixture = (name, category, price = 100) => ({ name, category: category._id, price, stock: 3, lowStock: 1 });
        const [first, knownNo, ...regular] = await Product.create([
            fixture("Zodiac collection tester", care, 200),
            fixture("Bright collection tester", care),
            ...Array.from({ length: 10 }, (_, index) => fixture(`Routine collection fixture ${index + 1}`, care)),
        ]);
        const [late, archived] = await Product.create([
            fixture("amber alpine balm", specialty, 250),
            fixture("amber alpine balm archived", outside),
            fixture("amber alpine balm outside collection", outside),
        ]);
        await Product.collection.bulkWrite([
            { updateOne: { filter: { _id: late._id }, update: { $set: { requiresPrescription: true } } } },
            { updateOne: { filter: { _id: knownNo._id }, update: { $set: { requiresPrescription: false } } } },
            { updateOne: { filter: { _id: archived._id }, update: { $set: { isArchived: true } } } },
        ]);
        const promo = await Promotion.create({ title: "Collection layout test discount", type: "OFFER", discountType: "PERCENTAGE",
            discountValue: 80, startTime: new Date(Date.now() - 60_000), endTime: new Date(Date.now() + 60_000),
            status: "ACTIVE", products: [late._id] });
        const slug = "collection-filters-test";
        const selected = [first, knownNo, ...regular, late, archived].map(item => item._id);
        const collection = await Collection.create({ title: "Collection filters test", slug, visibility: "discoverable", productIds: selected });
        const get = (params = "") => request("/collections/" + slug + params);
        const ids = result => result.body.products.map(item => item._id);
        try {
            const unfiltered = await get();
            assert.equal(unfiltered.status, 200);
            assert.equal(unfiltered.body.totalProducts, 13);
            assert.equal(unfiltered.body.totalPages, 2);
            assert.deepEqual(ids(unfiltered), selected.slice(0, 12).map(String));
            assert.deepEqual(ids(await get("?page=2")), [String(late._id)]);
            const matched = await get("?search=amber%20alpine%20balm&rx=required&category=" + specialty._id);
            assert.equal(matched.body.totalProducts, 1);
            assert.deepEqual(ids(matched), [String(late._id)]);
            assert.deepEqual(matched.body.categories.map(option => option.value), [String(care._id), String(specialty._id)]);
            assert.deepEqual(ids(await get("?rx=not_required")), [String(knownNo._id)]);
            assert.equal((await get("?category=" + care._id)).body.totalProducts, 12);
            assert.equal(ids(await get("?sort=name_asc"))[0], String(late._id));
            const lowest = await get("?sort=price_asc");
            assert.equal(ids(lowest)[0], String(late._id));
            assert.equal(lowest.body.products[0].effectivePrice, 50);
            assert.equal(ids(await get("?sort=price_desc"))[0], String(first._id));
            assert.equal((await get("?category=" + outside._id)).body.totalProducts, 0);
            assert.equal((await get("?rx=invalid")).status, 400);
            assert.equal((await get("?sort=price_asc&sort=price_desc")).status, 400);
            assert.equal((await get("?category=invalid")).status, 400);
            assert.deepEqual(Object.keys((await get("?view=summary")).body).sort(), ["collection", "success"]);
        } finally {
            await Collection.deleteOne({ _id: collection._id });
            await Promotion.deleteOne({ _id: promo._id });
        }
    });

    it("filters automatic home grid products by category descendants before ordering and limiting", async () => {
        const Category = db.getLocalCategoryModel();
        const parent = await Category.create({ name: "Home grid category" });
        const child = await Category.create({ name: "Home grid child", parentId: parent._id });
        const other = await Category.create({ name: "Another grid category" });
        const Product = db.getLocalProductModel();
        const common = { price: 100, stock: 5, lowStock: 1 };
        const [top, featured, newest] = await Product.create([
            { ...common, name: "Home bestseller", category: child._id, sold: 40, createdAt: new Date("2025-01-01") },
            { ...common, name: "Featured option", category: parent._id, sold: 1, createdAt: new Date("2025-02-01") },
            { ...common, name: "Newest home option", category: parent._id, sold: 6, createdAt: new Date("2025-03-01") },
            { ...common, name: "Unrelated bestseller", category: other._id, sold: 250, createdAt: new Date("2025-04-01") },
            { ...common, name: "Archived bestseller", category: parent._id, sold: 300, isArchived: true },
        ]);
        await Product.collection.updateOne({ _id: featured._id }, { $set: { isFeatured: true } });
        await db.getLocalPromotionModel().create({ title: "Home fixture discount", type: "OFFER",
            discountType: "PERCENTAGE", discountValue: 10, startTime: new Date(Date.now() - 60000),
            endTime: new Date(Date.now() + 60000), status: "ACTIVE", products: [top._id] });
        const get = (sort, extras = {}) => request("/products/storefront?" + new URLSearchParams({
            category: String(parent._id), limit: "2", sort, ...extras,
        }));
        const best = await get("bestselling");
        assert.equal(best.status, 200, JSON.stringify(best.body));
        assert.equal(best.body.totalProducts, 3);
        assert.deepEqual(best.body.products.map(product => product._id), [top, newest].map(product => String(product._id)));
        assert.equal((await get("newest")).body.products[0]._id, String(newest._id));
        assert.equal((await get("featured")).body.products[0]._id, String(featured._id));
        const sale = await get("newest", { onSale: "true" });
        assert.deepEqual(sale.body.products.map(product => product._id), [String(top._id)]);
        const unsoldCategory = await get("bestselling", { category: String(other._id), onSale: "true" });
        assert.equal(unsoldCategory.body.totalProducts, 0);
        for (const [sort, extras] of [["bestselling", {}], ["newest", {}], ["featured", {}], ["newest", { onSale: "true" }]]) {
            const cards = await get(sort, extras);
            const ids = await get(sort, { ...extras, view: "ids" });
            assert.equal(ids.status, 200, JSON.stringify(ids.body));
            assert.deepEqual(ids.body.productIds, cards.body.products.map(product => product._id));
            assert.equal(ids.body.totalProducts, cards.body.totalProducts);
            assert.equal(Object.hasOwn(ids.body, "products"), false);
        }
    });

    it("scopes curated collections by visibility and preserves product order across catalog views", async () => {
        const a = await product();
        const b = await product(0);
        const selected = [String(b._id), String(a._id)];
        const endpoint = "/collections/admin";
        const settings = { title: "Clinic selection", slug: "clinic-selection-test", description: "A test collection", curator: "Clinic", visibility: "draft", productIds: selected };
        assert.equal((await request(endpoint, { method: "POST", body: settings })).status, 401);
        assert.equal((await request(endpoint, { method: "POST", body: settings, cookie: customerAuth.cookie })).status, 401);
        const create = await request(endpoint, { method: "POST", body: settings, cookie: adminAuth.cookie });
        assert.equal(create.status, 201, JSON.stringify(create.body));
        const id = create.body.collection._id;
        assert.deepEqual(create.body.collection.products.map(item => item._id), selected);
        assert.equal((await request(endpoint, { method: "POST", body: settings, cookie: adminAuth.cookie })).status, 409);
        assert.equal((await request(endpoint, { cookie: customerAuth.cookie })).status, 401);
        assert.equal((await request("/collections/clinic-selection-test")).status, 404);
        assert.equal((await request("/collections/rail/" + id)).status, 404);
        assert.equal((await request("/products/storefront?collection=clinic-selection-test")).body.totalProducts, 0);
        const second = await request(endpoint, { method: "POST", body: { ...settings, slug: "clinic-secondary-test", productIds: [selected[0]] }, cookie: adminAuth.cookie });
        assert.equal(second.status, 201);
        assert.equal((await request("/products/admin?summary=true&collection=" + id + "&category=" + a.category + "&stock=in_stock&search=" + encodeURIComponent(a.name), { cookie: adminAuth.cookie })).body.totalProducts, 1);

        const update = (revision, body) => request(endpoint + "/" + id, { method: "PUT", body: { ...settings, revision, ...body }, cookie: adminAuth.cookie });
        const invalid = await update(0, { visibility: "discoverable", productIds: [selected[0], selected[0]] });
        assert.equal(invalid.status, 400);
        assert.equal((await update(0, { visibility: "link" })).status, 200);
        const shared = await request("/collections/clinic-selection-test");
        assert.equal(shared.status, 200);
        assert.deepEqual(shared.body.products.map(item => item._id), selected);
        assert.ok(!("productIds" in shared.body.collection));
        const summary = await request("/collections/clinic-selection-test?view=summary");
        assert.equal(summary.body.collection.title, settings.title);
        assert.equal(summary.body.products, undefined);
        assert.ok(!(await request("/collections")).body.collections.some(item => item._id === id));
        assert.equal((await request("/collections/rail/" + id)).status, 404);

        assert.equal((await update(0, { visibility: "discoverable" })).status, 409);
        const discoverable = await update(1, { visibility: "discoverable", productIds: selected.slice().reverse() });
        assert.equal(discoverable.status, 200, JSON.stringify(discoverable.body));
        assert.ok((await request("/collections")).body.collections.some(item => item._id === id));
        const search = await request("/products/storefront?facets=true&collection=clinic-selection-test&category=" + a.category);
        assert.deepEqual(search.body.products.map(item => item._id), [String(a._id)]);

        const section = { type: "products_grid", config: { collectionId: id, selectedProducts: [{ _id: selected[0] }] } };
        const home = await request("/homepage", { method: "PUT", body: { sections: [section] }, cookie: adminAuth.cookie });
        assert.equal(home.status, 200);
        try {
            const rail = await request("/collections/rail/" + id);
            const rendered = await request("/homepage?view=storefront-rail");
            assert.deepEqual(rail.body.rail.productIds, selected.slice().reverse());
            assert.deepEqual(rendered.body.sections[0].config.selectedProductIds, rail.body.rail.productIds);
            assert.equal(rendered.body.sections[0].config.ctaLink, "/collections/clinic-selection-test");
            assert.equal((await request("/homepage?view=storefront")).body.sections.length, 0);
            await db.getLocalProductModel().updateOne({ _id: b._id }, { $set: { isArchived: true } });
            assert.deepEqual((await request("/collections/clinic-selection-test")).body.products.map(item => item._id), [String(a._id)]);
            assert.equal((await update(2, { visibility: "draft" })).status, 200);
            assert.equal((await request("/homepage?view=storefront-rail")).body.sections.length, 0);
            const editor = await request("/homepage?view=editor", { cookie: adminAuth.cookie });
            assert.equal(editor.body.sections[0].config.collectionId, id);
            assert.equal((await request("/collections/clinic-selection-test")).status, 404);
            const current = await db.getLocalProductModel().findById(a._id).lean();
            assert.equal(String(current.category), String(a.category));
            assert.equal(current.stock, a.stock);
            assert.equal(current.requiresPrescription, a.requiresPrescription);
        } finally {
            await db.getLocalHomePageModel().deleteMany({});
            await db.getLocalProductCollectionModel().deleteMany({ slug: { $in: [settings.slug, "clinic-secondary-test"] } });
        }
    });

    it("preserves product grid selections and hydrates them with current products", async () => {
        const first = await product();
        const second = await product();
        const archived = await product();
        const pick = item => ({ _id: String(item._id) });
        const sections = [
            { type: "products_grid", order: 0, isVisible: true,
                config: { gridVariant: "standard", selectedProducts: [pick(second), pick(first), pick(archived)] } },
            { type: "products_grid", order: 1, isVisible: false,
                config: { gridVariant: "standard", selectedProducts: [pick(first)] } },
            { type: "products_grid", order: 2, isVisible: true,
                config: { gridVariant: "deals", productSource: "on_sale", productCount: 8, categoryId: String(second.category) } },
        ];
        const save = { method: "PUT", body: { sections } };
        try {
            assert.notEqual((await request("/homepage", { ...save, cookie: customerAuth.cookie })).status, 200);
            assert.equal((await request("/homepage", { ...save, cookie: adminAuth.cookie })).status, 200);
            const Product = db.getLocalProductModel();
            await Product.updateOne({ _id: second._id }, { $set: { price: 200, stock: 3 } });
            await Product.updateOne({ _id: archived._id }, { $set: { isArchived: true } });

            const { status, body } = await request("/homepage");
            assert.equal(status, 200);
            const [manual, hidden, automatic] = body.sections;
            assert.deepEqual(manual.config.selectedProducts.map(pick), [pick(second), pick(first)]);
            assert.equal(manual.config.selectedProducts[0].price, 200);
            assert.equal(manual.config.selectedProducts[0].stock, 3);
            assert.equal(hidden.isVisible, false);
            assert.deepEqual(hidden.config.selectedProducts.map(pick), [pick(first)]);
            assert.deepEqual(automatic.config, sections[2].config);
            const rail = await request("/homepage?view=storefront-rail");
            assert.equal(rail.status, 200);
            assert.equal(rail.body.sections.length, 2);
            assert.deepEqual(rail.body.sections[0].config.selectedProducts, []);
            assert.deepEqual(rail.body.sections[0].config.selectedProductIds, [String(second._id), String(first._id)]);
            assert.deepEqual(rail.body.sections[1].config, sections[2].config);
            const cards = await request(`/homepage/product-cards?ids=${second._id},${archived._id},${first._id}`);
            assert.equal(cards.status, 200);
            assert.deepEqual(cards.body.products.map(pick), [pick(second), pick(first)]);
            assert.equal(cards.body.products[0].stock, 3);
            assert.equal(cards.body.products[0].description, undefined);
            assert.equal((await request("/homepage/product-cards?ids=invalid")).status, 400);
            assert.equal((await request(`/homepage/product-cards?ids=${Array(7).fill(first._id).join(",")}`)).status, 400);
        } finally {
            await db.getLocalHomePageModel().deleteMany({});
        }
    });

    it("publishes a featured product by ID and serves current compact catalog data", async () => {
        const first = await product(2);
        const second = await product(0);
        const Product = db.getLocalProductModel();
        const Promotion = db.getLocalPromotionModel();
        await Product.updateOne({ _id: first._id }, { $set: { description: "Editor-only product copy" } });
        const promotion = await Promotion.create({
            title: "Featured product fixture offer", type: "OFFER", discountType: "PERCENTAGE", discountValue: 25,
            startTime: new Date(Date.now() - 60_000), endTime: new Date(Date.now() + 60_000),
            status: "ACTIVE", products: [first._id],
        });
        const adminOptions = { cookie: adminAuth.cookie };
        const save = (config, isVisible = true, options = adminOptions) => request("/homepage", {
            ...options, method: "PUT", body: { sections: [{ type: "featured_product", order: 0, isVisible, config }] },
        });
        const card = id => request(`/homepage/product-cards?view=featured&ids=${id}`);

        try {
            const firstId = String(first._id);
            const config = { productId: firstId, badge: "Featured", shortDescription: "A catalog pick" };
            assert.ok([401, 403].includes((await save(config, true, { cookie: customerAuth.cookie })).status));
            assert.equal((await save({ ...config, productId: [firstId] })).status, 400);
            assert.equal((await save({ ...config, badge: "x".repeat(65) })).status, 400);
            assert.equal((await save({ ...config, product: { price: 1 } })).status, 200);
            const editor = await request("/homepage?view=editor", adminOptions);
            assert.deepEqual(editor.body.sections[0].config, config);
            const storefront = await request("/homepage?view=storefront-rail");
            assert.deepEqual(storefront.body.sections[0].config, config);
            assert.equal((await request("/homepage?view=chrome")).body.sections.length, 0);

            const discounted = await card(firstId);
            assert.equal(discounted.status, 200);
            assert.equal(discounted.body.products[0].effectivePrice, 75);
            assert.equal(discounted.body.products[0].regularPrice, 100);
            assert.equal(discounted.body.products[0].inStock, true);
            assert.equal(discounted.body.products[0].description, undefined);
            assert.equal(discounted.body.products[0].category, undefined);

            await Promotion.deleteOne({ _id: promotion._id });
            await Product.updateOne({ _id: first._id }, { $set: { price: 125 } });
            assert.equal((await card(firstId)).body.products[0].effectivePrice, 125);
            await Product.updateOne({ _id: first._id }, { $set: { isArchived: true } });
            assert.deepEqual((await card(firstId)).body.products, []);
            assert.equal((await request("/homepage?view=editor", adminOptions)).body.sections[0].config.productId, firstId);

            const replacement = { ...config, productId: String(second._id) };
            assert.equal((await save(replacement)).status, 200);
            assert.equal((await request("/homepage?view=storefront-rail")).body.sections[0].config.productId, replacement.productId);
            assert.equal((await card(second._id)).body.products[0].inStock, false);
            assert.equal((await save(replacement, false)).status, 200);
            assert.deepEqual((await request("/homepage?view=storefront-rail")).body.sections, []);
        } finally {
            await Promotion.deleteOne({ _id: promotion._id });
            await db.getLocalHomePageModel().deleteMany({});
        }
    });

    it("serves scoped API representations while keeping existing routes compatible", async () => {
        const item = await product(10);
        const Product = db.getLocalProductModel();
        await Product.updateOne({ _id: item._id }, { $set: { description: "<p>Long editor-only fixture</p>" } });
        const key = "search=" + encodeURIComponent(item.name);
        const legacy = await request("/products/all?" + key);
        const compact = await request("/products/all?view=picker&" + key);
        assert.equal(compact.status, 200, JSON.stringify(compact.body));
        assert.equal(compact.body.products[0]._id, String(item._id));
        assert.equal(compact.body.products[0].description, undefined);
        assert.ok(Buffer.byteLength(JSON.stringify(compact.body)) < Buffer.byteLength(JSON.stringify(legacy.body)));
        assert.equal((await request("/products/all?view=private")).status, 400);
        assert.equal((await request("/products/all?view=order-picker")).status, 401);
        const seenCustomers = await request("/users/all?view=picker&limit=1&search=" + encodeURIComponent(customer.email),
            { cookie: adminAuth.cookie });
        assert.equal(seenCustomers.status, 200);
        assert.equal(seenCustomers.body.users[0]._id, String(customer._id));
        assert.deepEqual(Object.keys(seenCustomers.body.users[0]).sort(), ["_id", "email", "name"]);

        assert.notEqual((await request("/homepage?view=editor", { cookie: customerAuth.cookie })).status, 200);
        assert.equal((await request("/homepage?view=editor", { cookie: adminAuth.cookie })).status, 200);
        const chrome = await request("/homepage?view=chrome");
        const storefront = await request("/homepage?view=storefront");
        assert.equal(chrome.status, 200, JSON.stringify(chrome.body));
        assert.ok(chrome.body.sections.every(section => ["footer", "top_micro_bar", "whatsapp_fab"].includes(section.type)));
        assert.ok(storefront.body.sections.every(section => !["footer", "top_micro_bar", "whatsapp_fab"].includes(section.type)));

        const added = await request("/users/wishlist/add", { method: "POST", cookie: customerAuth.cookie, body: { productId: String(item._id) } });
        assert.ok([200, 201].includes(added.status), JSON.stringify(added.body));
        const saved = await request("/users/wishlist?view=summary", { cookie: customerAuth.cookie });
        const entry = saved.body.wishlist.find(product => product._id === String(item._id));
        assert.ok(entry);
        assert.equal(entry.description, undefined);
        assert.notEqual((await request("/users/wishlist?view=summary")).status, 200);

        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(item) });
        assert.equal(placed.status, 201, JSON.stringify(placed.body));
        const id = placed.body.order._id;
        await Product.updateOne({ _id: item._id }, { $set: { name: "Changed catalog name" } });
        const myOrders = await request("/orders/my-orders?view=summary&limit=1", { cookie: customerAuth.cookie });
        assert.equal(myOrders.status, 200, JSON.stringify(myOrders.body));
        const order = myOrders.body.orders[0];
        assert.equal(order._id, id);
        assert.equal(order.items[0].name, item.name);
        assert.deepEqual(order.items[0].product, { _id: String(item._id), slug: item.slug });
        assert.equal(order.recipient, undefined);
        assert.equal(order.history, undefined);
        assert.ok(myOrders.body.pagination.total >= 1);
        const adminOrders = await request("/orders/get-all?view=summary&limit=1&status=pending", { cookie: adminAuth.cookie });
        assert.equal(adminOrders.body.orders[0].recipient.street, undefined);
        assert.equal(adminOrders.body.orders[0].status, "pending");
        assert.notEqual((await request("/orders/get-all?view=summary", { cookie: customerAuth.cookie })).status, 200);
        const detail = await request("/orders/" + id + "?view=detail", { cookie: adminAuth.cookie });
        assert.equal(detail.body.order.isViewed, false);
        assert.equal(detail.body.order.items[0].name, item.name);
        assert.equal(detail.body.order.items[0].product.description, undefined);
        assert.equal((await request("/orders/" + id + "/mark-viewed", { method: "PATCH", cookie: adminAuth.cookie })).status, 200);
        assert.equal((await request("/orders/" + id + "?view=detail", { cookie: adminAuth.cookie })).body.order.isViewed, true);
        assert.equal((await request("/orders/" + id + "?view=detail")).status, 401);

        const Prescription = db.getLocalPrescriptionModel();
        const rx = await Prescription.create({ userId: customer._id, name: "Summary fixture", phone: "03000000000",
            image: "/fixture-private.webp", imagekitFileId: "fixture-private", address: { lat: 33.7, lng: 73.0, text: "Private fixture address" } });
        const rxList = await request("/prescriptions/my?view=summary&limit=1", { cookie: customerAuth.cookie });
        const prescription = rxList.body.prescriptions[0];
        assert.equal(prescription._id, String(rx._id));
        assert.equal(prescription.image, undefined);
        assert.equal(prescription.address, undefined);
        assert.equal((await request("/prescriptions/" + rx._id, { cookie: customerAuth.cookie })).body.prescription.image, "/fixture-private.webp");
        assert.equal((await request("/prescriptions/" + rx._id, { cookie: (await login(other)).cookie })).status, 404);
        assert.notEqual((await request("/prescriptions?view=summary", { cookie: customerAuth.cookie })).status, 200);
    });

    it("searches literal names and brands safely and validates malformed catalog filters", async () => {
        const p = await product(); p.name = `Literal (test)+ ${randomUUID()}`; p.brand = `Brand ${randomUUID()}`; await p.save();
        for (const search of [p.name, p.brand]) { const q = new URLSearchParams({ search }); assert.equal((await request(`/products/all?${q}`)).body.products[0]._id, String(p._id)); }
        assert.equal((await request("/products/all?category=constructor")).body.totalProducts, 0);
        const { money } = await import("../utils/orderPricing.js");
        for (const price of [0.335, 1.005, 0.33499999999999]) {
            const tiny = await product(2); tiny.price = price; await tiny.save();
            const bound = String(money(price));
            const q = new URLSearchParams({ search: tiny.name, minPrice: bound, maxPrice: bound });
            const result = await request(`/products/all?${q}`);
            assert.equal(result.body.totalProducts, 1); assert.equal(result.body.products[0].effectivePrice, money(price));
        }
        for (const extras of [{ minPrice: "-1" }, { minPrice: "2", maxPrice: "1" }, { minPrice: "NaN" }, { minRating: "6" }, { vendor: "bad-id" }, { availability: "maybe" }, { sort: "unknown" }, { sort: "constructor" }, { onSale: "yes" }, { page: "1.5" }]) {
            assert.equal((await request(`/products/all?${new URLSearchParams(extras)}`)).status, 400);
        }
    });

    it("merges variant checkout with authoritative pricing, atomic stock and once-only restoration", async () => {
        const item = await product(3);
        item.hasVariants = true;
        item.variants = [{ name: "Small", price: 100, stock: 1 }, { name: "Large", price: 250, stock: 2 }];
        await item.save();
        const [small, large] = item.variants;
        const lines = [{ product: String(item._id), variantId: String(small._id), quantity: 1 }, { product: String(item._id), variantId: String(large._id), quantity: 2 }];
        assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(item) })).status, 400);
        const key = randomUUID();
        const body = orderPayload(item, { items: lines });
        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body, key });
        assert.equal(placed.status, 201, JSON.stringify(placed.body));
        assert.equal(placed.body.order.items.reduce((sum, line) => sum + line.totalAmount, 0), 600);
        assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body, key })).status, 200);
        let saved = await db.getLocalProductModel().findById(item._id);
        assert.equal(saved.stock, 0); assert.deepEqual(saved.variants.map(v => v.stock), [0, 0]);
        const cancelled = await Promise.all([1, 2].map(() => request(`/orders/${placed.body.order._id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })));
        assert.ok(cancelled.every(result => result.status === 200));
        saved = await db.getLocalProductModel().findById(item._id);
        assert.equal(saved.stock, 3); assert.equal(saved.sold, 0); assert.deepEqual(saved.variants.map(v => v.stock), [1, 2]);
    });

    it("prevents competing variant oversells and rolls back an overdrawn shared stock order", async () => {
        const item = await product(1);
        item.variants = [{ name: "One", price: 120, stock: 1 }]; await item.save();
        const body = orderPayload(item, { items: [{ product: String(item._id), variantId: String(item.variants[0]._id), quantity: 1 }] });
        const results = await Promise.all([1, 2].map(() => request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body })));
        assert.equal(results.filter(result => result.status === 201).length, 1);
        const shared = await product(1);
        shared.variants = [{ name: "Red", price: 100, stock: 0 }, { name: "Blue", price: 200, stock: 0 }]; await shared.save();
        const lines = shared.variants.map(v => ({ product: String(shared._id), variantId: String(v._id), quantity: 1 }));
        const failed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(shared, { items: lines }) });
        assert.equal(failed.status, 409);
        assert.equal((await db.getLocalProductModel().findById(shared._id)).stock, 1);
        const placed = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(shared, { items: [lines[0]] }) });
        assert.equal(placed.status, 201); assert.equal(placed.body.order.items[0].usesSharedStock, true);
        assert.equal((await request(`/orders/${placed.body.order._id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })).status, 200);
        const saved = await db.getLocalProductModel().findById(shared._id);
        assert.equal(saved.stock, 1); assert.deepEqual(saved.variants.map(v => v.stock), [0, 0]);
    });

    it("keeps gateway credentials private and preserves passwords on unrelated admin saves", async () => {
        const payload = { taxAmount: 25, shippingFee: 120, shippingMethod: "standard",
            smsGatewayUsername: "synthetic-gateway-user", smsGatewayPassword: "synthetic-gateway-password",
            paymentMethods: [{ title: "COD", isActive: true, information: "Pay on delivery", imagekitFileId: "internal-file" },
                { title: "Disabled bank", isActive: false }] };
        assert.equal((await request("/settings/admin")).status, 401);
        assert.equal((await request("/settings/admin", { cookie: customerAuth.cookie })).status, 401);
        assert.equal((await request("/settings", { method: "PUT", body: payload })).status, 401);
        assert.equal((await request("/settings", { method: "PUT", body: payload, cookie: customerAuth.cookie })).status, 401);
        const saved = await request("/settings", { method: "PUT", body: payload, cookie: adminAuth.cookie });
        assert.equal(saved.status, 200);
        assert.equal(saved.body.settings.smsGatewayPasswordConfigured, true);
        assert.equal(saved.body.settings.smsGatewayPassword, undefined);
        const stored = await db.getLocalSettingsModel().findOne();
        assert.notEqual(stored.smsGatewayPassword, payload.smsGatewayPassword);
        assert.equal(decrypt(stored.smsGatewayPassword), payload.smsGatewayPassword);
        const publicResponse = await request("/settings");
        assert.equal(publicResponse.status, 200);
        assert.equal(publicResponse.body.settings.taxAmount, 25);
        assert.equal(publicResponse.body.settings.smsGatewayUsername, undefined);
        assert.equal(publicResponse.body.settings.smsGatewayPassword, undefined);
        assert.equal(publicResponse.body.settings.smsGatewayPasswordConfigured, undefined);
        assert.equal(publicResponse.body.settings.paymentMethods.length, 1);
        assert.equal(publicResponse.body.settings.paymentMethods[0].imagekitFileId, undefined);
        const managed = await request("/settings/admin", { cookie: adminAuth.cookie });
        assert.equal(managed.body.settings.smsGatewayUsername, payload.smsGatewayUsername);
        assert.equal(managed.body.settings.smsGatewayPassword, undefined);
        assert.equal(managed.body.settings.paymentMethods.length, 2);
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie,
            body: { ...payload, smsGatewayPassword: "" } })).status, 200);
        assert.equal((await db.getLocalSettingsModel().findOne()).smsGatewayPassword, stored.smsGatewayPassword);
        const replacement = await request("/settings", { method: "PUT", cookie: adminAuth.cookie,
            body: { ...payload, smsGatewayPassword: "replacement-test-only" } });
        assert.equal(replacement.status, 200);
        assert.equal(decrypt((await db.getLocalSettingsModel().findOne()).smsGatewayPassword), "replacement-test-only");
        await request("/settings", { method: "PUT", cookie: adminAuth.cookie,
            body: { ...payload, smsGatewayPassword: "", clearSmsGatewayPassword: true } });
        assert.equal((await db.getLocalSettingsModel().findOne()).smsGatewayPassword, "");
    });

    it("allows self and admin access but blocks cross-account reads and writes", async () => {
        assert.equal((await request(`/users/get/${customer._id}`, { cookie: customerAuth.cookie })).status, 200);
        assert.equal((await request(`/users/get/${other._id}`, { cookie: customerAuth.cookie })).status, 403);
        assert.equal((await request(`/users/update/${other._id}`, { method: "PUT", cookie: customerAuth.cookie,
            body: { name: "Unauthorized" } })).status, 403);
        assert.equal((await db.getLocalUserModel().findById(other._id)).name, other.name);
        const update = await request(`/users/update/${customer._id}`, { method: "PUT", cookie: customerAuth.cookie,
            body: { name: "Updated self" } });
        assert.equal(update.status, 200);
        assertSafe(update.body);
        assert.equal((await request(`/users/get/${other._id}`, { cookie: adminAuth.cookie })).status, 200);
    });

    it("tests draft providers without activation, protects metadata and throttles duplicate admin tests", async () => {
        const path = "/settings/sms/test";
        assert.equal((await request(path, { method: "POST", body: {} })).status, 401);
        assert.equal((await request(path, { method: "POST", body: {}, cookie: customerAuth.cookie })).status, 401);
        assert.equal((await request("/settings/sms/attempts")).status, 401);
        assert.equal((await request("/settings/sms/attempts", { cookie: customerAuth.cookie })).status, 401);
        const configuration = { smsProvider: "twilio", smsTwilioAccountSid: "AC" + "a".repeat(32),
            smsTwilioAuthToken: "synthetic-draft-token", smsTwilioFrom: "+12025550123" };
        const pending = await db.getLocalUserModel().create({ name: "Keep OTP", email: "provider-switch@example.test",
            password: "local-test-password", phoneVerificationOtp: "246810", phoneVerificationExpires: new Date(Date.now() + 60000) });
        const nativeFetch = globalThis.fetch;
        let sends = 0;
        globalThis.fetch = async (url, options) => {
            if (String(url).startsWith(base)) return nativeFetch(url, options);
            assert.ok(String(url).startsWith("https://api.twilio.com/"));
            sends++;
            return Response.json({ sid: "SM-draft-test", status: "queued" }, { status: 201 });
        };
        try {
            const invalid = await request(path, { method: "POST", cookie: adminAuth.cookie, body: { phone: "bad", configuration } });
            assert.equal(invalid.status, 400);
            const test = await request(path, { method: "POST", cookie: adminAuth.cookie, body: { phone: "03001234567", configuration } });
            assert.equal(test.status, 200);
            assert.equal(test.body.result.status, "accepted");
            const stored = await db.getLocalSettingsModel().findOne();
            assert.equal(stored.smsProvider, "sms_gate");
            assert.equal(stored.smsTwilioAuthToken, "");
            assert.equal((await request(path, { method: "POST", cookie: adminAuth.cookie, body: { phone: "03001234567", configuration } })).status, 429);
            assert.equal(sends, 1);
            const attempts = await request("/settings/sms/attempts", { cookie: adminAuth.cookie });
            assert.ok(attempts.body.attempts.some(a => a.messageId === "SM-draft-test"));
            const serialized = JSON.stringify(attempts.body);
            assert.ok(!serialized.includes("synthetic-draft-token"));
            assert.ok(!serialized.includes("03001234567"));
            assert.ok(!serialized.includes("246810"));
            assert.equal((await db.getLocalUserModel().findById(pending._id).select("+phoneVerificationOtp")).phoneVerificationOtp, "246810");
        } finally { globalThis.fetch = nativeFetch; }
    });

    it("activates providers with encrypted separate credentials, supports rollback, and rejects invalid switches", async () => {
        const config = { smsProvider: "twilio", smsTwilioAccountSid: "AC" + "b".repeat(32),
            smsTwilioAuthToken: "synthetic-active-token", smsTwilioFrom: "+12025550123",
            smsGatewayUsername: "retained-gateway-user", smsGatewayPassword: "retained-gateway-secret" };
        const save = body => request("/settings", { method: "PUT", cookie: adminAuth.cookie, body });
        assert.equal((await save({ smsProvider: "unknown" })).status, 400);
        assert.equal((await save({ smsProvider: "twilio" })).status, 400);
        assert.equal((await db.getLocalSettingsModel().findOne()).smsProvider, "sms_gate");
        const activated = await save(config);
        assert.equal(activated.status, 200);
        assert.equal(activated.body.settings.smsProvider, "twilio");
        assert.equal(activated.body.settings.smsTwilioAuthToken, undefined);
        assert.equal(activated.body.settings.smsTwilioAuthTokenConfigured, true);
        const stored = await db.getLocalSettingsModel().findOne();
        assert.equal(decrypt(stored.smsTwilioAuthToken), config.smsTwilioAuthToken);
        assert.equal((await request("/settings")).body.settings.smsTwilioAccountSid, undefined);
        assert.equal((await request("/settings")).body.settings.smsTwilioAuthTokenConfigured, undefined);
        assert.equal((await save({ smsProvider: "twilio", smsTwilioAuthToken: "" })).status, 200);
        assert.equal((await db.getLocalSettingsModel().findOne()).smsTwilioAuthToken, stored.smsTwilioAuthToken);
        const nativeFetch = globalThis.fetch;
        let sends = 0;
        globalThis.fetch = async (url, options) => {
            if (String(url).startsWith(base)) return nativeFetch(url, options);
            assert.ok(String(url).startsWith("https://api.twilio.com/"));
            assert.match(new URLSearchParams(options.body).get("Body"), /246810/);
            sends++;
            return Response.json({ sid: "SM-active-test", status: "queued" }, { status: 201 });
        };
        try {
            assert.equal(await sendSMS("REGISTRATION_OTP", "03001234567", { otp: "246810" }), true);
            assert.equal(sends, 1);
        } finally { globalThis.fetch = nativeFetch; }
        assert.equal((await save({ smsProvider: "sms_gate" })).status, 200);
        assert.equal(decrypt((await db.getLocalSettingsModel().findOne()).smsGatewayPassword), config.smsGatewayPassword);
    });

    it("discovers a configured HTTP service and stores its secrets without model or UI-specific fields", async () => {
        const original = process.env.SMS_HTTP_PROFILES_JSON;
        process.env.SMS_HTTP_PROFILES_JSON = JSON.stringify([{ id: "http_fixture", label: "Fixture SMS", url: "https://sms.example.test/send", encoding: "json",
            fields: [{ key: "apiKey", label: "API key", secret: true }, { key: "sender", label: "Sender" }],
            auth: { type: "header", header: "X-API-Key", field: "apiKey" }, body: { to: "{{phone}}", text: "{{message}}" },
            response: { successPath: "ok", successValues: [true], messageIdPath: "id" } }]);
        const save = body => request("/settings", { method: "PUT", cookie: adminAuth.cookie, body });
        try {
            const managed = await request("/settings/admin", { cookie: adminAuth.cookie });
            assert.ok(managed.body.settings.smsProviders.some(provider => provider.id === "http_fixture"));
            const configured = await save({ smsProvider: "http_fixture", smsConfiguration: { apiKey: "synthetic-flexible-secret", sender: "Zada" } });
            assert.equal(configured.status, 200);
            assert.equal(configured.body.settings.smsConfigurations.http_fixture.configured.apiKey, true);
            assert.equal(configured.body.settings.smsConfigurations.http_fixture.values.apiKey, undefined);
            assert.ok(!JSON.stringify(configured.body).includes("synthetic-flexible-secret"));
            const encrypted = (await db.getLocalSettingsModel().findOne()).smsConfigurations.get("http_fixture").values.get("apiKey");
            assert.equal(decrypt(encrypted), "synthetic-flexible-secret");
            assert.equal((await save({ smsProvider: "http_fixture", smsConfiguration: { apiKey: "", sender: "Zada 2" } })).status, 200);
            assert.equal((await db.getLocalSettingsModel().findOne()).smsConfigurations.get("http_fixture").values.get("apiKey"), encrypted);
            const nativeFetch = globalThis.fetch;
            globalThis.fetch = async (url, options) => {
                if (String(url).startsWith(base)) return nativeFetch(url, options);
                assert.equal(url, "https://sms.example.test/send");
                assert.equal(options.headers["X-API-Key"], "synthetic-flexible-secret");
                return Response.json({ ok: true, id: "flexible-provider-id" });
            };
            try { assert.equal(await sendSMS("ORDER_UPDATE", "03001234567", { name: "Test", orderId: "demo", status: "shipped" }), true); }
            finally { globalThis.fetch = nativeFetch; }
            const attempts = await request("/settings/sms/attempts", { cookie: adminAuth.cookie });
            assert.ok(attempts.body.attempts.some(attempt => attempt.provider === "http_fixture" && attempt.messageId === "flexible-provider-id"));
            const publicSettings = await request("/settings");
            assert.equal(publicSettings.body.settings.smsConfigurations, undefined);
            assert.equal(publicSettings.body.settings.smsProviders, undefined);
            assert.equal((await save({ smsProvider: "http_fixture", smsConfiguration: { url: "https://other.example.test" } })).status, 400);
        } finally {
            if (original === undefined) delete process.env.SMS_HTTP_PROFILES_JSON;
            else process.env.SMS_HTTP_PROFILES_JSON = original;
        }
    });

    it("keeps authentication secrets out of login, profile, user-list and document serialization", async () => {
        assertSafe(customerAuth.body);
        assertSafe((await request(`/users/get/${customer._id}`, { cookie: customerAuth.cookie })).body);
        assertSafe((await request("/users/all", { cookie: adminAuth.cookie })).body);
        const unverified = await db.getLocalUserModel().create({ name: "OTP test", email: "otp@example.test",
            password: "local-test-password", phoneVerificationOtp: "123456",
            phoneVerificationExpires: new Date(Date.now() + 60000) });
        assertSafe(unverified.toJSON());
        assertSafe(unverified.toObject());
        assert.equal((await db.getLocalUserModel().findById(unverified._id)).password, undefined);
        const verified = await request("/users/verify-phone", { method: "POST",
            body: { userId: String(unverified._id), otp: "123456" } });
        assert.equal(verified.status, 200);
        assertSafe(verified.body);
        assert.equal((await login(unverified)).status, 200);
    });

    it("limits order reads to the owner or an administrator and omits populated secrets", async () => {
        const item = await product();
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(item) });
        assert.equal(created.status, 201);
        const path = `/orders/${created.body.order._id}`;
        assert.equal((await request(path, { cookie: (await login(other)).cookie })).status, 404);
        const own = await request(path, { cookie: customerAuth.cookie });
        assert.equal(own.status, 200);
        assertSafe(own.body);
        const managed = await request(path, { cookie: adminAuth.cookie });
        assert.equal(managed.status, 200);
        assertSafe(managed.body);
    });

    it("protects every promotion management route and preserves public active offers", async () => {
        const item = await product();
        const data = { title: "Test offer", type: "OFFER", discountType: "PERCENTAGE", discountValue: 10,
            products: [String(item._id)], startTime: new Date(Date.now() - 60000).toISOString(),
            endTime: new Date(Date.now() + 86400000).toISOString() };
        const created = await request("/promotions", { method: "POST", cookie: adminAuth.cookie, body: data });
        assert.equal(created.status, 201);
        const id = created.body.promotion._id;
        for (const [method, path] of [["GET", "/promotions"], ["GET", `/promotions/${id}`],
            ["POST", "/promotions"], ["PUT", `/promotions/${id}`], ["DELETE", `/promotions/${id}`]]) {
            assert.equal((await request(path, { method, ...(method === "GET" ? {} : { body: data }) })).status, 401);
            assert.equal((await request(path, { method, cookie: customerAuth.cookie,
                ...(method === "GET" ? {} : { body: data }) })).status, 401);
        }
        assert.equal((await request("/promotions/active")).status, 200);
        assert.equal((await request(`/promotions/${id}`, { method: "PUT", cookie: adminAuth.cookie,
            body: { ...data, title: "Edited offer" } })).status, 200);
        assert.equal((await request(`/promotions/${id}`, { method: "DELETE", cookie: adminAuth.cookie })).status, 200);
    });

    it("forces customer payment and status defaults and derives fees from settings", async () => {
        const item = await product();
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie,
            body: orderPayload(item, { taxAmount: 0, shippingFee: 0, shippingMethod: "pickup", status: "delivered",
                payment: { method: "COD", ispaid: true }, userId: String(admin._id) }) });
        assert.equal(created.status, 201);
        const order = created.body.order;
        assert.equal(order.userId, String(customer._id));
        assert.equal(order.status, "pending");
        assert.equal(order.payment.ispaid, false);
        assert.equal(order.taxAmount, 20);
        assert.equal(order.shippingFee, 150);
        assert.equal(order.shippingMethod, "standard");
        assert.equal(order.grandTotal, 270);
    });

    it("preserves authorized administrator manual-order fields", async () => {
        const item = await product();
        const created = await request("/orders/place-order", { method: "POST", cookie: adminAuth.cookie,
            body: orderPayload(item, { userId: String(other._id), taxAmount: 5, shippingFee: 25,
                status: "shipped", payment: { method: "COD", ispaid: true } }) });
        assert.equal(created.status, 201);
        assert.equal(created.body.order.userId, String(other._id));
        assert.equal(created.body.order.grandTotal, 130);
        assert.equal(created.body.order.payment.ispaid, true);
        assert.equal(created.body.order.status, "shipped");
    });

    it("rejects invalid charges, quantities and payment methods without changing stock", async () => {
        const item = await product(10);
        for (const extra of [{ shippingFee: -1 }, { taxAmount: "Infinity" }, { payment: { method: "disabled" } },
            { shippingFee: [] }, { items: [{ product: String(item._id), quantity: true }] },
            { items: [{ product: String(item._id), quantity: 0.5 }] },
            { items: [{ product: String(item._id), quantity: "Infinity" }] }]) {
            assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie,
                body: orderPayload(item, extra) })).status, 400);
        }
        assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 10);
        assert.equal(await db.getLocalOrderModel().countDocuments({ "items.product": item._id }), 0);
    });

    it("combines duplicate lines before checking and decrementing stock", async () => {
        const item = await product(3);
        const lines = (quantity) => Array.from({ length: 2 }, () => ({ product: String(item._id), quantity }));
        assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie,
            body: orderPayload(item, { items: lines(2) }) })).status, 400);
        const valid = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie,
            body: orderPayload(item, { items: lines(1) }) });
        assert.equal(valid.status, 201);
        assert.equal(valid.body.order.items.length, 1);
        assert.equal(valid.body.order.items[0].quantity, 2);
        assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 1);
    });

    it("rolls inventory back if order persistence fails after stock updates", async () => {
        const item = await product(3);
        const Model = db.getLocalOrderModel();
        const save = Model.prototype.save;
        Model.prototype.save = function (...args) {
            if (this.recipient.name === "Forced rollback") throw new Error("Forced order insert failure");
            return save.apply(this, args);
        };
        try {
            const body = orderPayload(item);
            body.recipient.name = "Forced rollback";
            assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body })).status, 500);
        } finally { Model.prototype.save = save; }
        const remaining = await db.getLocalProductModel().findById(item._id);
        assert.equal(remaining.stock, 3);
        assert.equal(remaining.sold, 0);
        assert.equal(await Model.countDocuments({ "items.product": item._id }), 0);
    });

    it("allows only one competing checkout to buy the last unit", async () => {
        const item = await product(1);
        const outcomes = await Promise.all([1, 2].map(() => request("/orders/place-order", {
            method: "POST", cookie: customerAuth.cookie, body: orderPayload(item) })));
        assert.deepEqual(outcomes.map((result) => result.status).sort(), [201, 400]);
        const remaining = await db.getLocalProductModel().findById(item._id);
        assert.equal(remaining.stock, 0);
        assert.equal(remaining.sold, 1);
        assert.equal(await db.getLocalOrderModel().countDocuments({ "items.product": item._id }), 1);
    });

    it("rejects unauthenticated and expired socket connections", async () => {
        await assert.rejects(socket(), /Authentication required/);
        const expired = jwt.sign({ id: String(customer._id) }, process.env.JWT_ACCESS_SECRET, { expiresIn: -1 });
        await assert.rejects(socket(`accessToken=${expired}`), /Authentication required/);
    });

    it("uses verified socket identities for rooms and permits administrator subscriptions", async () => {
        const client = await socket(customerAuth.cookie);
        assert.deepEqual(await acknowledgement(client, "join_admin"), { success: false });
        assert.deepEqual(await acknowledgement(client, "join_user", String(other._id)), { success: false });
        assert.deepEqual(await acknowledgement(client, "join_user", String(customer._id)), { success: true });
        const rooms = getIO().sockets.sockets.get(client.id).rooms;
        assert.ok(rooms.has(`user_${customer._id}`));
        assert.ok(!rooms.has("admin_room"));
        assert.ok(!rooms.has(`user_${other._id}`));
        const staff = await socket(adminAuth.cookie);
        assert.deepEqual(await acknowledgement(staff, "join_admin"), { success: true });
        assert.ok(getIO().sockets.sockets.get(staff.id).rooms.has("admin_room"));
    });

    it("retains every address and zero coordinates, allows clearing, and rejects invalid coordinates", async () => {
        const path = `/users/update/${customer._id}`;
        const addresses = [{ street: "First", lat: 0, lng: 0 }, { street: "Second", city: "Bannu", lat: 32.99, lng: 70.6 }];
        const saved = await request(path, { method: "PUT", cookie: customerAuth.cookie, body: { addresses } });
        assert.equal(saved.status, 200);
        assert.equal(saved.body.user.addresses.length, 2);
        assert.equal(saved.body.user.addresses[0].lat, 0);
        assert.equal(saved.body.user.addresses[0].lng, 0);
        assert.equal(saved.body.user.addresses[1].lat, 32.99);
        for (const invalid of [[{ lat: 91 }], [{ lng: -181 }], [{ lat: true }], "invalid"]) {
            assert.equal((await request(path, { method: "PUT", cookie: customerAuth.cookie, body: { addresses: invalid } })).status, 400);
        }
        assert.equal((await db.getLocalUserModel().findById(customer._id)).addresses.length, 2);
        const cleared = await request(path, { method: "PUT", cookie: customerAuth.cookie, body: { addresses: [] } });
        assert.equal(cleared.status, 200);
        assert.deepEqual(cleared.body.user.addresses, []);
    });

    it("filters products by category ID, exact name, legacy label, and descendants", async () => {
        const item = await product();
        const Category = db.getLocalCategoryModel();
        const parent = await Category.create({ name: "personal care" });
        const child = await Category.create({ name: "skin test", parentId: parent._id });
        await db.getLocalProductModel().updateOne({ _id: item._id }, { category: child._id });
        for (const category of [String(parent._id), String(child._id), "personal care", "Personal"]) {
            const result = await request(`/products/all?category=${encodeURIComponent(category)}`);
            assert.equal(result.status, 200);
            assert.deepEqual(result.body.products.map(p => p._id), [String(item._id)]);
        }
        const unknown = await request("/products/all?category=does-not-exist");
        assert.equal(unknown.status, 200);
        assert.equal(unknown.body.products.length, 0);
    });

    it("returns actual catalog review counts and averages without fabricated ratings", async () => {
        const item = await product();
        const path = `/products/all?category=${item.category}`;
        const empty = await request(path);
        assert.equal(empty.body.products[0].reviewCount, 0);
        assert.equal(empty.body.products[0].averageRating, 0);
        await db.getLocalReviewModel().create({ user: customer._id, product: item._id,
            name: "Test reviewer", rating: 4, comment: "Synthetic regression review" });
        await db.getLocalReviewModel().create({ user: other._id, product: item._id,
            name: "Second reviewer", rating: 5, comment: "Synthetic regression review" });
        const rated = await request(path);
        assert.equal(rated.body.products[0].reviewCount, 2);
        assert.equal(rated.body.products[0].averageRating, 4.5);
        assert.equal(rated.body.products[0].price, 100);
    });

    it("reports paid non-cancelled revenue, real period trends, and per-product low-stock thresholds", async () => {
        const item = await product(10);
        await db.getLocalProductModel().updateOne({ _id: item._id }, { lowStock: 20 });
        const healthy = await product(6);
        await db.getLocalProductModel().updateOne({ _id: healthy._id }, { lowStock: 2 });
        const legacy = await product(4);
        await db.getLocalProductModel().collection.updateOne({ _id: legacy._id }, { $unset: { lowStock: "" } });
        const disabled = await product(1);
        await db.getLocalProductModel().updateOne({ _id: disabled._id }, { lowStock: 0 });
        const Order = db.getLocalOrderModel();
        for (const [day, amount, paid, status, isDeleted] of [
            [10, 200, true, "delivered", false], [10, 700, false, "pending", false],
            [10, 800, true, "cancelled", false], [10, 900, true, "delivered", true],
            [9, 100, true, "delivered", false],
        ]) await Order.create({ ...orderPayload(item), userId: customer._id,
            items: [{ product: item._id, quantity: 1, price: amount, totalAmount: amount }],
            grandTotal: amount, payment: { method: "COD", ispaid: paid }, status, isDeleted,
            createdAt: new Date(`2028-01-${String(day).padStart(2, "0")}T12:00:00.000Z`) });
        const response = await request("/orders/dashboard-stats?startDate=2028-01-10T00:00:00.000Z&endDate=2028-01-10T23:59:59.999Z", { cookie: adminAuth.cookie });
        assert.equal(response.status, 200);
        const stats = response.body.stats;
        assert.equal(stats.totalSales, 200);
        assert.equal(stats.totalOrders, 3);
        assert.equal(stats.averageOrderValue, 450);
        assert.equal(stats.trends.revenue, 100);
        assert.equal(stats.trends.orders, 200);
        assert.equal(stats.dailySales.reduce((total, day) => total + day.total, 0), 200);
        const low = stats.inventory.lowStock.map(p => p._id);
        assert.ok(low.includes(String(item._id)));
        assert.ok(low.includes(String(legacy._id)));
        assert.ok(!low.includes(String(healthy._id)));
        assert.ok(!low.includes(String(disabled._id)));
        assert.equal((await request("/orders/dashboard-stats?startDate=invalid", { cookie: adminAuth.cookie })).status, 400);
    });

    it("reports failed SMS delivery honestly and keeps verification recoverable without replacing a valid code", async () => {
        const registration = await request("/users/register", { method: "POST", body: {
            name: "Pending SMS", email: "pending-sms@example.test", phone: "03001234567", password: "local-test-password",
        } });
        assert.equal(registration.status, 201);
        assert.equal(registration.body.smsSent, false);
        assert.equal(registration.body.verificationRequired, true);
        assert.match(registration.body.message, /could not be sent/);
        const userId = registration.body.userId;
        const pending = await db.getLocalUserModel().findById(userId).select("+phoneVerificationOtp");
        await db.getLocalUserModel().updateOne({ _id: userId }, { $set: { phoneVerificationLastSentAt: new Date(Date.now() - 61000) } });
        const resend = await request("/users/resend-otp", { method: "POST", body: { userId } });
        assert.equal(resend.status, 503);
        assert.equal(resend.body.success, false);
        assert.equal(resend.body.smsSent, false);
        assert.equal((await db.getLocalUserModel().findById(userId).select("+phoneVerificationOtp")).phoneVerificationOtp, pending.phoneVerificationOtp);
        const loginResult = await request("/users/login", { method: "POST", body: { email: "pending-sms@example.test", password: "local-test-password" } });
        assert.equal(loginResult.body.userId, userId);
        assertSafe(registration.body);
    });

    it("reports successful OTP delivery and allows verification after a successful resend", async () => {
        const nativeFetch = globalThis.fetch;
        process.env.SMS_GATE_USERNAME = "test-only";
        process.env.SMS_GATE_PASSWORD = "test-only";
        let code, sends = 0;
        globalThis.fetch = async (url, options) => {
            if (String(url).startsWith(base)) return nativeFetch(url, options);
            assert.equal(String(url), "https://api.sms-gate.app/3rdparty/v1/messages");
            const message = JSON.parse(options.body).textMessage.text;
            code = message.match(/\b\d{6}\b/)[0];
            sends++;
            return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
        };
        try {
            const registration = await request("/users/register", { method: "POST", body: {
                name: "Delivered SMS", email: "delivered-sms@example.test", phone: "03001234568", password: "local-test-password",
            } });
            assert.equal(registration.status, 201);
            assert.equal(registration.body.smsSent, true);
            const userId = registration.body.userId;
            await db.getLocalUserModel().updateOne({ _id: userId }, { $set: { phoneVerificationLastSentAt: new Date(Date.now() - 61000) } });
            const resent = await request("/users/resend-otp", { method: "POST", body: { userId } });
            assert.equal(resent.status, 200);
            assert.equal(resent.body.smsSent, true);
            const verified = await request("/users/verify-phone", { method: "POST", body: { userId, otp: code } });
            assert.equal(verified.status, 200);
            assert.equal(verified.body.user.isPhoneVerified, true);
            assert.equal(sends, 2);
        } finally {
            globalThis.fetch = nativeFetch;
            process.env.SMS_GATE_USERNAME = "";
            process.env.SMS_GATE_PASSWORD = "";
        }
    });


    it("restores inventory exactly once under concurrent cancellation and records refunds idempotently", async () => {
        const item = await product(10);
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(item) });
        const id = created.body.order._id;
        assert.equal((await request(`/orders/payment/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { ispaid: "false" } })).status, 400);
        assert.equal((await request(`/orders/payment/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { ispaid: true } })).status, 200);
        const cancelled = await Promise.all(Array.from({ length: 4 }, () => request(`/orders/${id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })));
        assert.ok(cancelled.every(result => result.status === 200));
        const storedProduct = await db.getLocalProductModel().findById(item._id);
        assert.equal(storedProduct.stock, 10);
        assert.equal(storedProduct.sold, 0);
        const storedOrder = await db.getLocalOrderModel().findById(id);
        assert.equal(storedOrder.grandTotal, 0);
        assert.equal(storedOrder.payment.ispaid, true);
        assert.equal(storedOrder.refundDue, created.body.order.grandTotal);
        assert.equal((await request(`/orders/delete/${id}`, { method: "DELETE", cookie: adminAuth.cookie })).status, 409);
        const refund = { amount: storedOrder.refundDue, reference: "synthetic-refund-1" };
        for (let n = 0; n < 2; n++) assert.equal((await request(`/orders/${id}/refunds`, { method: "POST", cookie: adminAuth.cookie, body: refund })).status, 200);
        assert.equal((await db.getLocalOrderModel().findById(id)).refunds.length, 1);
        assert.equal((await request(`/orders/${id}/refunds`, { method: "POST", cookie: adminAuth.cookie, body: { amount: 1, reference: "over-refund" } })).status, 409);
        assert.equal((await request(`/orders/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { status: "pending" } })).status, 409);
    });

    it("enforces transitions and rolls back inventory restoration when an item is missing", async () => {
        const item = await product(10), second = await product(10);
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie,
            body: orderPayload(item, { items: [{ product: String(item._id), quantity: 1 }, { product: String(second._id), quantity: 1 }] }) });
        const id = created.body.order._id;
        await db.getLocalProductModel().deleteOne({ _id: second._id });
        assert.equal((await request(`/orders/${id}/cancel`, { method: "PUT", cookie: customerAuth.cookie, body: {} })).status, 409);
        assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 9);
        assert.equal((await db.getLocalOrderModel().findById(id)).status, "pending");
        for (const [status, expected] of [["delivered", 409], ["shipped", 200], ["pending", 409], ["delivered", 200]])
            assert.equal((await request(`/orders/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { status } })).status, expected);
        assert.equal((await request(`/orders/${id}/items/${created.body.order.items[0]._id}/cancel`, { method: "PUT", cookie: adminAuth.cookie, body: {} })).status, 409);
    });

    it("keeps partial cancellation totals and refunds consistent when the last item is cancelled", async () => {
        const first = await product(10), second = await product(10);
        const created = await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body: orderPayload(first, { items: [{ product: String(first._id), quantity: 1 }, { product: String(second._id), quantity: 1 }] }) });
        const id = created.body.order._id, total = created.body.order.grandTotal;
        await request(`/orders/payment/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { ispaid: true } });
        for (const [index, item] of created.body.order.items.entries()) {
            const response = await request(`/orders/${id}/items/${item._id}/cancel`, { method: "PUT", cookie: adminAuth.cookie, body: {} });
            assert.equal(response.status, 200);
            assert.equal(response.body.order.grandTotal, index === 0 ? total - item.totalAmount : 0);
            assert.equal(response.body.order.refundDue, index === 0 ? item.totalAmount : total);
        }
        assert.equal((await db.getLocalOrderModel().findById(id)).status, "cancelled");
    });

    it("limits OTP guesses, resend cooldown, and login attempts", async () => {
        const user = await db.getLocalUserModel().create({ name: "OTP limit", email: "otp-limit@example.test", password: "local-test-password", phone: "03000000007",
            phoneVerificationOtp: "123456", phoneVerificationExpires: new Date(Date.now() + 600000), phoneVerificationLastSentAt: new Date() });
        const userId = String(user._id);
        assert.equal((await request("/users/resend-otp", { method: "POST", body: { userId } })).status, 429);
        for (let n = 0; n < 5; n++) assert.equal((await request("/users/verify-phone", { method: "POST", body: { userId, otp: "999999" } })).status, 400);
        assert.equal((await request("/users/verify-phone", { method: "POST", body: { userId, otp: "123456" } })).status, 400);
        for (let n = 0; n < 10; n++) await request("/users/login", { method: "POST", body: { email: "nonexistent-limit@example.test", password: "incorrect" } });
        assert.equal((await request("/users/login", { method: "POST", body: { email: "nonexistent-limit@example.test", password: "incorrect" } })).status, 429);
        const crossSite = await fetch(base + "/api/users/login", { method: "POST", headers: { Origin: "https://untrusted.example", "Content-Type": "application/json" }, body: "{}" });
        assert.equal(crossSite.status, 403);
    });


    it("deduplicates concurrent checkout and rejects a changed payload with the same key", async () => {
        const item = await product(1), key = randomUUID(), body = orderPayload(item);
        const replies = await Promise.all(Array.from({ length: 4 }, () => request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, key, body })));
        assert.ok(replies.every(reply => [200, 201].includes(reply.status)), JSON.stringify(replies));
        assert.equal(new Set(replies.map(reply => reply.body.order._id)).size, 1);
        assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 0);
        assert.equal((await db.getLocalProductModel().findById(item._id)).sold, 1);
        assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, key, body: { ...body, recipient: { ...body.recipient, name: "Changed" } } })).status, 409);
        const noKey = await fetch(base + "/api/orders/place-order", { method: "POST", headers: { "Content-Type": "application/json", cookie: customerAuth.cookie }, body: JSON.stringify(body) });
        assert.equal(noKey.status, 400);
    });

    it("denies customer and anonymous access across administration endpoints", async () => {
        const id = String(admin._id);
        const routes = [
            ["POST", "/categories/create"], ["PATCH", `/categories/update/${id}`], ["DELETE", `/categories/delete/${id}`],
            ["POST", "/products/create"], ["PATCH", `/products/update/${id}`], ["DELETE", `/products/delete/${id}`],
            ["POST", "/hero"], ["PUT", `/hero/${id}`], ["DELETE", `/hero/${id}`],
            ["PUT", "/homepage"], ["DELETE", "/homepage/reset"], ["POST", "/homepage/upload-image"],
            ["POST", "/menus"], ["PUT", `/menus/${id}`], ["DELETE", `/menus/${id}`],
            ["GET", "/orders/get-all"], ["PATCH", `/orders/payment/${id}`], ["POST", `/orders/${id}/refunds`],
            ["GET", "/prescriptions"], ["PUT", `/prescriptions/${id}/status`], ["DELETE", `/prescriptions/${id}`],
            ["GET", "/promotions"], ["POST", "/promotions"], ["PUT", `/promotions/${id}`],
            ["GET", "/settings/admin"], ["PUT", "/settings"], ["POST", "/settings/sms/test"],
            ["GET", "/sms-templates"], ["POST", "/sms-templates/seed"],
            ["POST", "/staff"], ["PUT", `/staff/${id}`], ["DELETE", `/staff/${id}`],
            ["GET", "/users/all"], ["POST", "/users/add"],
            ["POST", "/vendors"], ["POST", "/vendors/upload-image"], ["PUT", `/vendors/${id}`], ["DELETE", `/vendors/${id}`],
        ];
        for (const [method, path] of routes) for (const cookie of [undefined, customerAuth.cookie]) {
            const response = await request(path, { method, cookie, ...(method === "GET" ? {} : { body: {} }) });
            assert.ok([401, 403].includes(response.status), `${method} ${path}: ${response.status}`);
        }
        assert.equal((await request(`/users/get/${other._id}`, { cookie: customerAuth.cookie })).status, 403);
        assert.equal((await request(`/users/update/${other._id}`, { method: "PUT", cookie: customerAuth.cookie, body: { role: "admin" } })).status, 403);
        const self = await request(`/users/update/${customer._id}`, { method: "PUT", cookie: customerAuth.cookie, body: { role: "admin", isPhoneVerified: true, sessionVersion: 999 } });
        assert.equal(self.status, 200);
        assert.equal((await db.getLocalUserModel().findById(customer._id)).role, "user");
        const Prescription = db.getLocalPrescriptionModel();
        const foreign = await Prescription.create({ userId: other._id, name: "Private", phone: "00000000000", address: { lat: 0, lng: 0 }, image: "/synthetic", imagekitFileId: "synthetic" });
        const own = await request("/prescriptions/my", { cookie: customerAuth.cookie });
        assert.ok(!own.body.prescriptions.some(prescription => prescription._id === String(foreign._id)));
    });

    it("round-trips encrypted backups with BSON types and indexes and refuses overwrite or tampering", async () => {
        const { createBackup, restoreBackup } = await import("../utils/databaseBackup.js");
        const source = db.getLocalUserModel().db.useDb("backup_fixture");
        const target = db.getLocalUserModel().db.useDb("restore_fixture");
        const collection = source.db.collection("sample");
        await collection.createIndex({ code: 1 }, { unique: true });
        await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        const when = new Date(), key = "ab".repeat(32);
        const inserted = await collection.insertOne({ code: "synthetic", when });
        const bytes = await createBackup(source, key);
        assert.ok(!bytes.includes(Buffer.from("synthetic")));
        const tampered = Buffer.from(bytes); tampered[tampered.length - 1] ^= 1;
        await assert.rejects(() => restoreBackup(target, tampered, key));
        assert.equal(await restoreBackup(target, bytes, key), 1);
        const restored = await target.db.collection("sample").findOne({ _id: inserted.insertedId });
        assert.equal(restored.when.getTime(), when.getTime());
        await assert.rejects(() => target.db.collection("sample").insertOne({ code: "synthetic" }), error => error.code === 11000);
        await assert.rejects(() => restoreBackup(target, bytes, key), /empty dedicated database/);
    });


    it("preserves settings on partial saves and rejects invalid shipping values atomically", async () => {
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { shippingMethod: "express" } })).status, 200);
        let settings = await db.getLocalSettingsModel().findOne();
        assert.equal(settings.taxAmount, 20); assert.equal(settings.shippingFee, 150);
        for (const body of [{ taxAmount: -1 }, { shippingFee: "not-a-number" }, { advancedShipping: { distanceRatePerKm: -1 } }])
            assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body })).status, 400);
        settings = await db.getLocalSettingsModel().findOne();
        assert.equal(settings.taxAmount, 20); assert.equal(settings.shippingFee, 150);
    });

    it("persists multiple variant images with a legacy main image and rejects invalid selections", async () => {
        const p = await product();
        p.images = [{ url: "https://example.test/front.webp", filePath: "front.webp", fileId: "front" }, { url: "https://example.test/back.webp", filePath: "back.webp", fileId: "back" }];
        p.variants = [{ name: "Blue", price: 100, stock: 10, imageIndex: 1, active: true }];
        p.hasVariants = true;
        await p.save();
        const variant = { _id: String(p.variants[0]._id), name: "Blue", price: 100, lowStock: 5, active: true };
        const patch = async imageIndices => {
            const form = new FormData();
            form.set("data", JSON.stringify({ revision: 0, variants: [{ ...variant, imageIndices }] }));
            return fetch(base + `/api/products/update/${p._id}`, { method: "PATCH", headers: { cookie: adminAuth.cookie }, body: form });
        };
        for (const selection of [[-1], [2], [1.5], [0, 0], ["0"], "0", null]) assert.equal((await patch(selection)).status, 400);
        assert.equal((await patch([1, 0])).status, 200);
        const loaded = await request(`/products/get/${p._id}`);
        assert.deepEqual(loaded.body.product.variants[0].imageIndices, [1, 0]);
        assert.equal(loaded.body.product.variants[0].imageIndex, 1);
        assert.equal(loaded.body.product.variants[0].stock, 10);
    });

    it("serves fresh, minimal admin edit data and preserves revision-safe saves", async () => {
        const p = await product();
        const path = `/products/admin/${p._id}/edit`;
        assert.equal((await request(path)).status, 401);
        assert.equal((await request(path, { cookie: customerAuth.cookie })).status, 401);
        assert.equal((await request("/products/admin/not-an-id/edit", { cookie: adminAuth.cookie })).status, 400);
        assert.equal((await request("/products/admin/000000000000000000000001/edit", { cookie: adminAuth.cookie })).status, 404);
        let loaded = await request(path, { cookie: adminAuth.cookie });
        assert.equal(loaded.status, 200);
        assert.equal(loaded.body.product._id, String(p._id));
        assert.equal(loaded.body.product.category, String(p.category));
        assert.equal(loaded.body.product.price, 100);
        for (const field of ["effectivePrice", "promotion", "reviews", "researchSources"]) assert.equal(field in loaded.body.product, false);
        const response = await fetch(base + "/api" + path, { headers: { cookie: adminAuth.cookie } });
        assert.equal(response.headers.get("cache-control"), "no-store");
        const form = new FormData();
        form.set("data", JSON.stringify({ name: "Edited through ID route", revision: loaded.body.product.revision || 0 }));
        const saved = await fetch(base + `/api/products/update/${p._id}`, { method: "PATCH", headers: { cookie: adminAuth.cookie }, body: form });
        assert.equal(saved.status, 200);
        loaded = await request(path, { cookie: adminAuth.cookie });
        assert.equal(loaded.body.product.name, "Edited through ID route");
        assert.equal(loaded.body.product.revision, 1);
        assert.equal((await fetch(base + `/api/products/update/${p._id}`, { method: "PATCH", headers: { cookie: adminAuth.cookie }, body: form })).status, 409);
        await db.getLocalProductModel().updateOne({ _id: p._id }, { $set: { isArchived: true } });
        assert.equal((await request(path, { cookie: adminAuth.cookie })).status, 404);
    });

    it("persists radius settings and rejects invalid radius configuration without changing saved values", async () => {
        const advancedShipping = { calculationMethod: "flat", freeDeliveryEnabled: true, freeDeliveryRadiusKm: 3, storeLocation: { lat: 0, lng: 0 } };
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { advancedShipping } })).status, 200);
        const publicSettings = await request("/settings");
        assert.equal(publicSettings.body.settings.advancedShipping.freeDeliveryRadiusKm, 3);
        assert.equal(publicSettings.body.settings.advancedShipping.freeDeliveryEnabled, true);
        for (const invalid of [0, -1, "invalid", null]) {
            assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { advancedShipping: { ...advancedShipping, freeDeliveryRadiusKm: invalid } } })).status, 400);
        }
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { advancedShipping: { ...advancedShipping, storeLocation: { lat: 91, lng: 0 } } } })).status, 400);
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { advancedShipping: { ...advancedShipping, freeDeliveryEnabled: "true" } } })).status, 400);
        const saved = await db.getLocalSettingsModel().findOne();
        assert.equal(saved.advancedShipping.freeDeliveryRadiusKm, 3);
        assert.equal(saved.advancedShipping.storeLocation.lat, 0);
    });

    it("supports zero-stock admin products and validates edits without altering sales counters", async () => {
        const { getImageKit } = await import("../config/imagekit.js");
        const sharp = (await import("sharp")).default;
        const savedEnv = [process.env.IMAGEKIT_PUBLIC_KEY, process.env.IMAGEKIT_PRIVATE_KEY, process.env.IMAGEKIT_URL_ENDPOINT];
        process.env.IMAGEKIT_PUBLIC_KEY = "synthetic-public"; process.env.IMAGEKIT_PRIVATE_KEY = "synthetic-private"; process.env.IMAGEKIT_URL_ENDPOINT = "https://example.test";
        const files = getImageKit().files, upload = files.upload;
        files.upload = async () => ({ fileId: "synthetic", url: "https://example.test/image.webp", filePath: "/image.webp", name: "image.webp" });
        try {
            const category = await db.getLocalCategoryModel().create({ name: `zero-stock-${++number}` });
            const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).png().toBuffer();
            const form = new FormData();
            form.set("data", JSON.stringify({ name: `Zero stock ${number}`, category: String(category._id), price: 0, stock: 0, lowStock: 0, minPrice: "", maxPrice: "", vendor: "" }));
            form.append("images", new Blob([png], { type: "image/png" }), "test.png");
            const created = await fetch(base + "/api/products/create", { method: "POST", headers: { cookie: adminAuth.cookie }, body: form });
            assert.equal(created.status, 201);
            const id = (await created.json()).product._id;
            let uploadCalls = 0;
            files.upload = async () => { uploadCalls++; throw new Error("Must not upload invalid input"); };
            const invalidForm = new FormData();
            invalidForm.set("data", JSON.stringify({ stock: -1 }));
            invalidForm.append("images", new Blob([png], { type: "image/png" }), "invalid.png");
            const rejected = await fetch(base + `/api/products/update/${id}`, { method: "PATCH", headers: { cookie: adminAuth.cookie }, body: invalidForm });
            assert.equal(rejected.status, 400); assert.equal(uploadCalls, 0);
            for (const fields of [{ stock: -1 }, { stock: 1.5 }, { price: -2 }, { images: "bad" }])
                assert.equal((await request(`/products/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify(fields) } })).status, 400);
            const edited = await request(`/products/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ stock: 5, sold: 999, price: 10 }) } });
            assert.equal(edited.status, 409);
            const adjustment = await request(`/products/${id}/stock-adjustments`, { method: "POST", cookie: adminAuth.cookie, body: { delta: 5, expectedRevision: 0, reason: "Opening receipt" } });
            assert.equal(adjustment.status, 200); assert.equal(adjustment.body.product.stock, 5); assert.equal(adjustment.body.product.sold, 0);
            for (const variant of [{ name: "Bad", price: -1, stock: 1 }, { name: "Bad", price: 5, stock: 0.5 }, { name: "Bad", price: "", stock: 1 }]) {
                const rejectedVariant = await request(`/products/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ variants: [variant] }) } });
                assert.equal(rejectedVariant.status, 400);
            }
            const variantEdit = await request(`/products/update/${id}`, { method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ variants: [{ name: "Small", price: 10, stock: 2 }, { name: "Large", price: 20, stock: 3 }] }) } });
            assert.equal(variantEdit.status, 200); assert.equal(variantEdit.body.product.stock, 5); assert.equal(variantEdit.body.product.price, 10); assert.equal(variantEdit.body.product.variants.length, 2); assert.equal(variantEdit.body.product.hasVariants, true);
            assert.equal((await request("/products/create", { method: "POST", cookie: adminAuth.cookie, body: {} })).status, 400);
            assert.equal((await request("/products/all?limit=0")).status, 400);
            assert.equal((await request("/products/all?page=-1")).status, 400);
        } finally {
            files.upload = upload;
            for (const [index, key] of ["IMAGEKIT_PUBLIC_KEY", "IMAGEKIT_PRIVATE_KEY", "IMAGEKIT_URL_ENDPOINT"].entries()) {
                if (savedEnv[index] === undefined) delete process.env[key]; else process.env[key] = savedEnv[index];
            }
        }
    });

    it("handles admin prescription processing and rejects invalid statuses without saving", async () => {
        const Model = db.getLocalPrescriptionModel();
        const prescription = await Model.create({ userId: customer._id, name: "Synthetic", phone: "00000000000", address: { lat: 0, lng: 0 }, image: "/test", imagekitFileId: "test" });
        for (const status of ["processing", "completed"]) {
            const response = await request(`/prescriptions/${prescription._id}/status`, { method: "PUT", cookie: adminAuth.cookie, body: { status } });
            assert.equal(response.status, 200); assert.equal(response.body.prescription.status, status);
        }
        assert.equal((await request(`/prescriptions/${prescription._id}/status`, { method: "PUT", cookie: adminAuth.cookie, body: { status: "invalid" } })).status, 400);
        assert.equal((await Model.findById(prescription._id)).status, "completed");
        assert.equal((await request(`/prescriptions/${prescription._id}/mark-viewed`, { method: "PUT", cookie: adminAuth.cookie, body: {} })).status, 200);
    });

    it("keeps a seven-day session, bounds renewed access and rejects expired or revoked sessions", async () => {
        const { generateToken } = await import("../utils/jwt.js");
        const now = Math.floor(Date.now() / 1000), week = 7 * 24 * 60 * 60;
        const splitCookie = (cookie, name) => cookie.split("; ").find(part => part.startsWith(name + "="))?.split("=")[1];
        const session = await login(customer);
        const refreshAtLogin = jwt.decode(splitCookie(session.cookie, "refreshToken"));
        const accessAtLogin = jwt.decode(splitCookie(session.cookie, "accessToken"));
        assert.equal(refreshAtLogin.exp - refreshAtLogin.iat, week);
        assert.equal(accessAtLogin.exp - accessAtLogin.iat, 900);

        const expiredAccess = generateToken(customer, -1, process.env.JWT_ACCESS_SECRET);
        const refresh = generateToken(customer, week, process.env.JWT_REFRESH_SECRET, now - (week - 45));
        const expired = generateToken(customer, week, process.env.JWT_REFRESH_SECRET, now - week);
        const atDaySeven = await request("/orders/my-orders", { cookie: "accessToken=" + expiredAccess + "; refreshToken=" + refresh });
        assert.equal(atDaySeven.status, 200);
        const renewed = jwt.decode(splitCookie(atDaySeven.cookie, "accessToken"));
        assert.equal(renewed.exp, jwt.decode(refresh).exp);
        assert.equal(splitCookie(atDaySeven.cookie, "refreshToken"), undefined);
        const accessRenewal = await request("/users/getAccessToken", { cookie: "refreshToken=" + refresh });
        assert.equal(accessRenewal.status, 200);
        assert.equal(jwt.decode(splitCookie(accessRenewal.cookie, "accessToken")).exp, renewed.exp);
        const invalid = await request("/orders/my-orders", { cookie: "accessToken=" + expiredAccess + "; refreshToken=" + expired });
        assert.equal(invalid.status, 401);
        assert.equal(invalid.body.code, "SESSION_EXPIRED");
        assert.equal((await request("/users/getAccessToken", { cookie: "refreshToken=" + expired })).status, 401);
        const revoked = generateToken({ ...customer.toObject(), sessionVersion: 123 }, "1h", process.env.JWT_REFRESH_SECRET);
        assert.equal((await request("/users/getAccessToken", { cookie: "refreshToken=" + revoked })).body.code, "SESSION_EXPIRED");

        const client = await socket(session.cookie);
        try {
            const connection = getIO().sockets.sockets.get(client.id);
            assert.equal(connection.data.expiresAt, refreshAtLogin.exp * 1000);
        } finally {
            client.close();
        }
    });

    it("supports vendor admin CRUD and returns a client error for malformed IDs", async () => {
        const created = await request("/vendors", { method: "POST", cookie: adminAuth.cookie, body: { name: `Vendor ${++number}` } });
        assert.equal(created.status, 201);
        const id = created.body.vendor._id;
        const edited = await request(`/vendors/${id}`, { method: "PUT", cookie: adminAuth.cookie, body: { description: "Updated" } });
        assert.equal(edited.status, 200); assert.equal(edited.body.vendor.description, "Updated");
        assert.equal((await request("/vendors/not-an-id", { method: "PUT", cookie: adminAuth.cookie, body: {} })).status, 400);
        assert.equal((await request(`/vendors/${id}`, { method: "DELETE", cookie: adminAuth.cookie })).status, 200);
        assert.equal((await request(`/vendors/${id}`, { method: "PUT", cookie: adminAuth.cookie, body: {} })).status, 404);
    });

    it("round-trips saved coordinates and rejects incomplete or out-of-range delivery locations", async () => {
        const addresses = [{ street: "Exact unit", city: "Town", lat: 0, lng: 0 }];
        const saved = await request(`/users/update/${customer._id}`, { method: "PUT", cookie: customerAuth.cookie, body: { addresses } });
        assert.equal(saved.status, 200);
        const loaded = await request(`/users/get/${customer._id}`, { cookie: customerAuth.cookie });
        assert.equal(loaded.body.user.addresses[0].street, "Exact unit");
        assert.equal(loaded.body.user.addresses[0].lat, 0); assert.equal(loaded.body.user.addresses[0].lng, 0);
        assert.equal((await request(`/users/update/${customer._id}`, { method: "PUT", cookie: customerAuth.cookie, body: { addresses: [{ street: "Bad", lat: 4 }] } })).status, 400);
        const item = await product(10);
        for (const coords of [{ lat: 99, lng: 0 }, { lat: 1 }, { lat: true, lng: 0 }]) {
            const body = orderPayload(item); Object.assign(body.recipient, coords);
            assert.equal((await request("/orders/place-order", { method: "POST", cookie: customerAuth.cookie, body })).status, 400);
        }
        for (const coords of [{ address_lat: "91", address_lng: "0" }, { address_lat: "12bad", address_lng: "0" }, { address_lat: "0" }])
            assert.equal((await request("/prescriptions", { method: "POST", cookie: customerAuth.cookie, body: coords })).status, 400);
        assert.equal((await request("/settings", { method: "PUT", cookie: adminAuth.cookie, body: { advancedShipping: { storeLocation: { lat: 91, lng: 0 } } } })).status, 400);
    });

    it("completes a customer journey through OTP, profile, search, wishlist, checkout, review, cancellation and logout", async () => {
        const nativeFetch = globalThis.fetch;
        process.env.SMS_GATE_USERNAME = "test-only"; process.env.SMS_GATE_PASSWORD = "test-only";
        let otp;
        globalThis.fetch = async (url, options) => {
            if (String(url).startsWith(base)) return nativeFetch(url, options);
            assert.equal(String(url), "https://api.sms-gate.app/3rdparty/v1/messages");
            const text = JSON.parse(options.body).textMessage.text;
            const match = text.match(/\b\d{6}\b/); if (match) otp = match[0];
            return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
        };
        try {
            const credentials = { name: "Journey customer", email: "journey@example.test", phone: "03001234991", password: "local-test-password" };
            const registered = await request("/users/register", { method: "POST", body: credentials });
            assert.equal(registered.status, 201); assert.equal(registered.body.smsSent, true);
            assert.equal((await request("/users/login", { method: "POST", body: credentials })).status, 403);
            const verified = await request("/users/verify-phone", { method: "POST", body: { userId: registered.body.userId, otp } });
            assert.equal(verified.status, 200); assertSafe(verified.body);
            const cookie = verified.cookie;
            assert.equal((await request("/users/verify-phone", { method: "POST", body: { userId: registered.body.userId, otp } })).status, 400);
            const address = { street: "Unit 7", city: "Bannu", country: "Pakistan", lat: 32.99, lng: 70.6 };
            assert.equal((await request(`/users/update/${registered.body.userId}`, { method: "PUT", cookie, body: { addresses: [address] } })).status, 200);
            const profile = await request(`/users/get/${registered.body.userId}`, { cookie });
            assert.equal(profile.body.user.addresses[0].street, address.street);
            const item = await product(4);
            const results = await request(`/products/all?search=${encodeURIComponent(item.name)}`);
            assert.ok(results.body.products.some(entry => entry._id === String(item._id)));
            const wishes = await Promise.all(Array.from({ length: 4 }, () => request("/users/wishlist/add", { method: "POST", cookie, body: { productId: String(item._id) } })));
            assert.ok(wishes.every(result => result.status === 200));
            assert.equal((await request("/users/wishlist", { cookie })).body.wishlist.length, 1);
            const key = randomUUID(), payload = orderPayload(item, { recipient: { ...address, name: credentials.name, phone: credentials.phone } });
            const placed = await request("/orders/place-order", { method: "POST", cookie, key, body: payload });
            assert.equal(placed.status, 201);
            const replay = await request("/orders/place-order", { method: "POST", cookie, key, body: payload });
            assert.equal(replay.body.order._id, placed.body.order._id);
            const orders = await request("/orders/my-orders", { cookie });
            assert.equal(orders.body.orders.length, 1); assertSafe(orders.body);
            assert.equal((await request("/reviews", { method: "POST", cookie, body: { productId: String(item._id), rating: 5, comment: "Synthetic review" } })).status, 201);
            assert.equal((await request("/reviews", { method: "POST", cookie, body: { productId: String(item._id), rating: 5, comment: "Duplicate" } })).status, 400);
            assert.equal((await request(`/orders/${placed.body.order._id}/cancel`, { method: "PUT", cookie, body: { reason: "Changed mind" } })).status, 200);
            assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 4);
            assert.equal((await request(`/users/wishlist/remove/${item._id}`, { method: "DELETE", cookie })).body.wishlist.length, 0);
            assert.equal((await request("/users/logout", { method: "POST", cookie })).status, 200);
            assert.equal((await request("/orders/my-orders", { cookie })).status, 401);
            assert.equal((await request("/users/login", { method: "POST", body: credentials })).status, 200);
        } finally { globalThis.fetch = nativeFetch; process.env.SMS_GATE_USERNAME = ""; process.env.SMS_GATE_PASSWORD = ""; }
    });

    it("allows a customer prescription upload and isolates it from other customers", async () => {
        const { getImageKit } = await import("../config/imagekit.js");
        const files = getImageKit().files, original = files.upload;
        const sharp = (await import("sharp")).default;
        files.upload = async () => ({ fileId: "customer-prescription", url: "https://example.test/prescription.webp", filePath: "/prescription.webp" });
        try {
            const buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).png().toBuffer();
            const form = new FormData();
            form.set("name", "Prescription customer"); form.set("phone", "00000000000"); form.set("address_text", "Exact address"); form.set("address_lat", "0"); form.set("address_lng", "0");
            form.append("image", new Blob([buffer], { type: "image/png" }), "prescription.png");
            const response = await fetch(base + "/api/prescriptions", { method: "POST", headers: { cookie: customerAuth.cookie }, body: form });
            assert.equal(response.status, 201);
            const created = (await response.json()).prescription;
            assert.equal(created.address.lat, 0); assert.equal(created.userId, String(customer._id));
            assert.ok((await request("/prescriptions/my", { cookie: customerAuth.cookie })).body.prescriptions.some(entry => entry._id === created._id));
            const otherSession = await login(other);
            assert.ok(!(await request("/prescriptions/my", { cookie: otherSession.cookie })).body.prescriptions.some(entry => entry._id === created._id));
        } finally { files.upload = original; }
    });

    it("uses a private prescription to approve exactly one matching checkout", async () => {
        const { default: sharp } = await import("sharp");
        const item = await product(4);
        const classify = value => request("/products/update/" + item._id, {
            method: "PATCH", cookie: adminAuth.cookie, body: { data: JSON.stringify({ requiresPrescription: value }) },
        });
        assert.equal((await classify("true")).status, 400);
        assert.equal((await classify(true)).status, 200);
        const editable = await request("/products/admin/" + item._id + "/edit", { cookie: adminAuth.cookie });
        assert.equal(editable.body.product.requiresPrescription, true);
        const body = orderPayload(item);
        const check = cookie => request("/prescriptions/checkout/status", {
            method: "POST", cookie, body: { items: body.items },
        });
        const place = (cookie, order = body) => request("/orders/place-order", { method: "POST", cookie, body: order });
        assert.equal((await check(customerAuth.cookie)).body.status, "required");
        assert.equal((await place(customerAuth.cookie)).status, 409);

        const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: "white" } }).png().toBuffer();
        const form = new FormData();
        form.append("image", new Blob([png], { type: "image/png" }), "sample.png");
        form.append("items", JSON.stringify(body.items));
        const uploaded = await fetch(base + "/api/prescriptions/checkout", {
            method: "POST", headers: { cookie: customerAuth.cookie }, body: form,
        });
        assert.equal(uploaded.status, 201, JSON.stringify(await uploaded.clone().json()));
        assert.equal((await uploaded.json()).status, "pending");
        assert.equal((await check(customerAuth.cookie)).body.status, "pending");
        const otherSession = await login(other);
        assert.equal((await check(otherSession.cookie)).body.status, "required");
        const document = await db.getLocalPrescriptionModel().findOne({ userId: customer._id, "checkoutItems.product": item._id });
        const path = "/prescriptions/" + document._id;
        const decide = (status, action) => request(path + "/status", {
            method: "PUT", cookie: adminAuth.cookie, body: { status, action },
        });
        assert.equal((await request(path, { cookie: customerAuth.cookie })).body.prescription.privateImage, undefined);
        assert.equal((await fetch(base + "/api" + path + "/checkout-image", { headers: { cookie: customerAuth.cookie } })).status, 401);
        assert.equal((await decide("processing")).status, 200);
        assert.equal((await decide("completed", "approve_checkout")).status, 409);
        const image = await fetch(base + "/api" + path + "/checkout-image", { headers: { cookie: adminAuth.cookie } });
        assert.equal(image.status, 200);
        assert.equal(image.headers.get("content-type"), "image/webp");
        assert.match(image.headers.get("cache-control"), /no-store/);
        assert.ok((await image.arrayBuffer()).byteLength > 0);
        assert.equal((await decide("completed", "approve_checkout")).status, 200);
        assert.equal((await check(customerAuth.cookie)).body.status, "approved");
        assert.equal((await place(customerAuth.cookie, { ...body, items: [{ ...body.items[0], quantity: 2 }] })).status, 409);

        const order = await place(customerAuth.cookie);
        assert.equal(order.status, 201, JSON.stringify(order.body));
        assert.equal(String((await db.getLocalPrescriptionModel().findById(document._id)).consumedOrder), order.body.order._id);
        assert.equal((await place(customerAuth.cookie)).status, 409);
        assert.equal((await db.getLocalProductModel().findById(item._id)).stock, 3);
    });

    it("disconnects subscriptions on logout", async () => {
        const client = await socket(customerAuth.cookie);
        const disconnected = once(client, "disconnect");
        assert.equal((await request("/users/logout", { method: "POST", cookie: customerAuth.cookie })).status, 200);
        await disconnected;
        assert.equal(client.connected, false);
        assert.equal((await request("/orders/my-orders", { cookie: customerAuth.cookie })).status, 401);
        const fresh = await login(customer);
        assert.equal((await request("/orders/my-orders", { cookie: fresh.cookie })).status, 200);
    });
});
