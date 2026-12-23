import { it } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bundle = await build({
    stdin: { resolveDir: resolve("."), loader: "jsx", contents: `
        import { create, act } from "react-test-renderer";
        import { Suspense, use, useState } from "react";
        import { Provider } from "react-redux";
        import { configureStore } from "@reduxjs/toolkit";
        import OrderDetails from "./src/Pages/Admin/OrderDetailsPage.jsx";
        import MobileBottomNav from "./src/Components/Bars/MobileBottomNav.jsx";
        import { usePendingActions } from "./src/hooks/usePendingActions.js";
        import RefundRecordForm from "./src/Components/RefundRecordForm.jsx";
        import { ReturnBadge, ReturnTimeline } from "./src/Components/ReturnProgress.jsx";
        import { MemoryRouter, Routes, Route, useNavigate } from "react-router-dom";

        const text = node => node.children.filter(value => typeof value === "string").join("");
        const button = (renderer, label) => renderer.root.findAllByType("button").find(node => text(node) === label);
        const deferred = () => {
            let resolve;
            const promise = new Promise(done => { resolve = done; });
            return { promise, resolve };
        };

        export async function returnProgressControls() {
            globalThis.IS_REACT_ACT_ENVIRONMENT = true;
            let renderer;
            let recorded;
            const requestId = "test-return-01";
            try {
                await act(async () => {
                    renderer = create(<MemoryRouter>
                        <ReturnBadge summary={{ openCount: 2, stage: "requested", kind: "return" }} to="/orders/one#returns" />
                        <ReturnTimeline progress={{ steps: [{ stage: "refund_pending" }, { stage: "partially_refunded", at: "2026-11-10T12:00:00Z" }] }} />
                        <RefundRecordForm tracking={{ totalOutstanding: 100, orderOutstanding: 40, requests: [{ id: requestId, outstanding: 60 }] }}
                            onRecord={async input => { recorded = input; return true; }} />
                    </MemoryRouter>);
                });
                const badge = renderer.root.findByType("a");
                const current = renderer.root.findByProps({ "aria-current": "step" });
                const inputs = () => renderer.root.findAllByType("input");
                const submit = () => renderer.root.findByType("form").props.onSubmit({ preventDefault() {} });
                await act(async () => { await submit(); });
                const guarded = recorded === undefined && inputs()[0].props.disabled;
                await act(async () => { renderer.root.findByType("select").props.onChange({ target: { value: requestId } }); });
                const limit = inputs()[0].props.max;
                await act(async () => {
                    inputs()[0].props.onChange({ target: { value: "30" } });
                    inputs()[1].props.onChange({ target: { value: "provider-ref" } });
                });
                await act(async () => { await submit(); });
                return { badgeLink: badge.props.href, currentStage: text(current.findAllByType("span").at(-1)), guarded, limit, recorded };
            } finally {
                await act(async () => { renderer?.unmount(); });
            }
        }

        export async function orderActions() {
            globalThis.IS_REACT_ACT_ENVIRONMENT = true;
            globalThis.document = { body: {} };
            const status = deferred();
            const cancellation = deferred();
            const order = { _id: "order-01", status: "pending", isViewed: true, createdAt: "2026-11-08", items: [], recipient: {}, payment: {}, grandTotal: 0 };
            const store = configureStore({ reducer: () => ({ auth: { user: { role: "admin" } } }) });
            let statusCalls = 0;
            let cancelCalls = 0;
            globalThis.testOrder = order;
            globalThis.updateTestOrder = async () => {
                statusCalls++;
                const result = await status.promise;
                if (result?.success) globalThis.testOrder = { ...order, status: "shipped" };
                return result;
            };
            globalThis.cancelTestOrder = () => { cancelCalls++; return cancellation.promise; };
            let renderer;
            try {
                await act(async () => {
                    renderer = create(<Provider store={store}><MemoryRouter initialEntries={["/orders/order-01"]}><Routes>
                        <Route path="/orders/:id" element={<OrderDetails />} />
                    </Routes></MemoryRouter></Provider>);
                });
                await act(async () => { button(renderer, "Cancel Order").props.onClick(); });
                const textarea = () => renderer.root.findByType("textarea");
                await act(async () => { textarea().props.onChange({ target: { value: "Customer request" } }); });
                let cancelResult;
                await act(async () => {
                    const confirm = button(renderer, "Confirm cancellation").props.onClick;
                    cancelResult = confirm();
                    confirm();
                });
                const close = renderer.root.findAllByType("button").find(node => node.props["aria-label"] === "Close cancellation dialog");
                const cancellationPending = close.props.disabled && textarea().props.disabled;
                await act(async () => {
                    cancellation.resolve({ success: false, message: "Connection timed out" });
                    await cancelResult;
                });
                const failedDraftRetained = textarea().props.value === "Customer request"
                    && renderer.root.findAll(node => node.props.role === "alert").some(node => text(node) === "Connection timed out");
                await act(async () => { close.props.onClick(); });
                let statusResult;
                await act(async () => {
                    const click = button(renderer, "Mark as shipped").props.onClick;
                    statusResult = click();
                    click();
                });
                const focusedFeedback = button(renderer, "Updating…").props["aria-busy"] && button(renderer, "Verify Payment").props.disabled;
                await act(async () => {
                    status.resolve({ success: true });
                    await statusResult;
                });
                return { statusCalls, cancelCalls, cancellationPending, failedDraftRetained, focusedFeedback, nextStatus: Boolean(button(renderer, "Mark as delivered")) };
            } finally {
                await act(async () => { renderer?.unmount(); });
                delete globalThis.document;
            }
        }

        export async function chainedSubmit() {
            globalThis.IS_REACT_ACT_ENVIRONMENT = true;
            const address = deferred();
            const submission = deferred();
            const calls = [];
            function Form() {
                const { pending, run } = usePendingActions();
                const [error, setError] = useState("");
                return <form onSubmit={async event => {
                    event.preventDefault();
                    try {
                        await run("form", "Saving address…", async setStage => {
                            calls.push("address");
                            await address.promise;
                            setStage("Submitting…");
                            calls.push("submit");
                            const result = await submission.promise;
                            if (!result) throw new Error("Request timed out");
                        });
                    } catch (error) { setError(error.message); }
                }}>
                    <button disabled={Boolean(pending.form)}>{pending.form || "Submit"}</button>
                    {error && <p role="alert">{error}</p>}
                </form>;
            }
            let renderer;
            try {
                await act(async () => { renderer = create(<Form />); });
                let request;
                await act(async () => {
                    const submit = renderer.root.findByType("form").props.onSubmit;
                    request = submit({ preventDefault() {} });
                    submit({ preventDefault() {} });
                });
                const addressBusy = button(renderer, "Saving address…").props.disabled;
                await act(async () => { address.resolve(); });
                const submitBusy = button(renderer, "Submitting…").props.disabled;
                await act(async () => { submission.resolve(false); await request; });
                const unlocked = !button(renderer, "Submit").props.disabled;
                return { calls, addressBusy, submitBusy, unlocked, error: text(renderer.root.findByType("p")) };
            } finally {
                await act(async () => { renderer?.unmount(); });
            }
        }

        export async function mobileNavigation() {
            const products = deferred();
            const store = configureStore({
                reducer: () => ({ auth: { isAuthenticated: false }, cart: { items: [] } }),
            });
            let loginRequests = 0;
            function SlowProducts() {
                use(products.promise);
                return <h1>Products</h1>;
            }
            function Store() {
                const navigate = useNavigate();
                return <>
                    <MobileBottomNav onProfileLogin={() => { loginRequests++; }} />
                    <button onClick={() => navigate(-1)}>Back</button>
                    <Suspense fallback={<p>Loading page</p>}>
                        <Routes>
                            <Route path="/" element={<h1>Home</h1>} />
                            <Route path="/categories" element={<SlowProducts />} />
                            <Route path="/cart" element={<h1>Cart</h1>} />
                        </Routes>
                    </Suspense>
                </>;
            }
            let renderer;
            try {
                await act(async () => {
                    renderer = create(<Provider store={store}><MemoryRouter><Store /></MemoryRouter></Provider>);
                });
                const link = path => renderer.root.findAllByType("a").find(node => node.props.href === path);
                const tap = path => link(path).props.onClick({
                    button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
                });
                const heading = () => text(renderer.root.findByType("h1"));
                await act(async () => { tap("/profile"); });
                const guestStaysOnHome = heading() === "Home" && loginRequests === 1;
                await act(async () => { tap("/categories"); tap("/categories"); });
                const focusedFeedback = link("/categories").props["aria-disabled"] === true
                    && link("/cart").props["aria-disabled"] === undefined
                    && text(renderer.root.findByProps({ role: "status" })) === "Opening Categories…";
                await act(async () => { tap("/cart"); });
                const switched = heading() === "Cart" && link("/cart").props["aria-current"] === "page";
                await act(async () => { button(renderer, "Back").props.onClick(); });
                const oneHistoryEntry = heading() === "Home";
                await act(async () => { tap("/categories"); });
                await act(async () => { products.resolve(); });
                const completed = heading() === "Products"
                    && link("/categories").props["aria-current"] === "page"
                    && link("/categories").props["aria-disabled"] === undefined;
                return { guestStaysOnHome, focusedFeedback, switched, oneHistoryEntry, completed };
            } finally {
                await act(async () => { renderer?.unmount(); });
            }
        }
    ` }, bundle: true, platform: "node", format: "esm", jsx: "automatic", write: false,
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    plugins: [{ name: "async-actions-boundaries", setup(plugin) {
        plugin.onResolve({ filter: /^(react|react-test-renderer)(\/.*)?$/ }, args => ({
            path: args.kind === "require-call" ? require.resolve(args.path) : pathToFileURL(require.resolve(args.path)).href, external: true,
        }));
        plugin.onResolve({ filter: /^react-dom$|\/useDialog$|\/orders\.api\.js$/ }, args => ({ path: args.path, namespace: "async-test" }));
        plugin.onLoad({ filter: /.*/, namespace: "async-test" }, args => ({
            contents: args.path === "react-dom" ? "export const createPortal = children => children;"
                : args.path.endsWith("/useDialog") ? "export const useDialog = () => {};"
                    : `
                        export const useGetOrderById = () => ({ data: { order: globalThis.testOrder } });
                        export const useMarkOrderViewed = () => ({ markOrderViewed() {} });
                        export const useUpdateOrderStatus = () => ({ updateOrderStatus: globalThis.updateTestOrder });
                        export const useCancelOrder = () => ({ cancelOrder: globalThis.cancelTestOrder });
                        export const useCancelOrderItem = () => ({});
                        export const useUpdatePaymentStatus = () => ({});
                        export const useDeleteOrder = () => ({});
                        export const useRecordRefund = () => ({});
                    `,
        }));
    } }],
});

const directory = await mkdtemp(join(tmpdir(), "zada-async-actions-"));
let scenarios;
try {
    const file = join(directory, "scenarios.mjs");
    await writeFile(file, bundle.outputFiles[0].text);
    scenarios = await import(pathToFileURL(file).href);
} finally {
    await rm(directory, { recursive: true, force: true });
}

it("locks overlapping order actions and keeps the cancellation reason on failure", async () => {
    assert.deepEqual(await scenarios.orderActions(), {
        statusCalls: 1, cancelCalls: 1, cancellationPending: true, failedDraftRetained: true,
        focusedFeedback: true, nextStatus: true,
    });
});

it("keeps consecutive request stages busy and unlocks a failed keyboard submission", async () => {
    assert.deepEqual(await scenarios.chainedSubmit(), {
        calls: ["address", "submit"], addressBusy: true, submitBusy: true, unlocked: true, error: "Request timed out",
    });
});

it("acknowledges a slow mobile tab, ignores repeat taps, and lets the user switch destinations", async () => {
    assert.deepEqual(await scenarios.mobileNavigation(), {
        guestStaysOnHome: true, focusedFeedback: true, switched: true, oneHistoryEntry: true, completed: true,
    });
});

it("links the return badge to the timeline and records a payout against the selected return", async () => {
    assert.deepEqual(await scenarios.returnProgressControls(), {
        badgeLink: "/orders/one#returns", currentStage: "Partially refunded", guarded: true, limit: 60,
        recorded: { amount: 30, reference: "provider-ref", returnRequestId: "test-return-01" },
    });
});
