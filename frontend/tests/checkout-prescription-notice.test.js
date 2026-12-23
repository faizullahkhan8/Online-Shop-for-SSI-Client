import { it } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, rm, writeFile } from "node:fs/promises";

it("exposes prescription upload and refresh actions while preventing a duplicate upload", async () => {
    const folder = new URL("../node_modules/.cache/checkout-prescription-test/", import.meta.url);
    const bundle = new URL("notice.mjs", folder);
    await mkdir(folder, { recursive: true });
    try {
        const result = await build({
            entryPoints: ["src/Components/CheckoutPrescriptionNotice.jsx"],
            bundle: true, platform: "node", format: "esm", jsx: "automatic", packages: "external", write: false,
        });
        await writeFile(bundle, result.outputFiles[0].text);
        const [{ default: Notice }, { default: React }, { create, act }] = await Promise.all([
            import(bundle.href), import("react"), import("react-test-renderer"),
        ]);
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        const items = [{ product: "507f1f77bcf86cd799439011", name: "Test item", quantity: 1 }];
        let renderer, uploads = 0, rechecks = 0, pendingUpload;
        const upload = {
            isPending: false,
            mutateAsync: request => {
                assert.equal(request.file.name, "test.png");
                assert.deepEqual(request.items, items);
                uploads++;
                return new Promise(resolve => { pendingUpload = resolve; });
            },
        };
        const status = {
            isSuccess: true, isFetching: false, isPending: false,
            data: { status: "required", items },
            refetch: () => { rechecks++; },
        };
        const view = () => React.createElement(Notice, { status, upload, items, userId: "test-account" });
        const button = label => renderer.root.findAllByType("button").find(button => button.children.includes(label));
        try {
            await act(async () => { renderer = create(view()); });
            assert.equal(button("Upload for review").props.disabled, true);
            await act(async () => { renderer.root.findByType("input").props.onChange({ target: { files: [{ name: "invalid.pdf", type: "application/pdf", size: 100 }] } }); });
            assert.equal(button("Upload for review").props.disabled, true);
            assert.ok(renderer.root.findAll(node => node.props.role === "alert").some(node => node.children.includes("Choose a JPG, PNG or WebP image up to 5 MB.")));
            await act(async () => { renderer.root.findByType("input").props.onChange({ target: { files: [{ name: "test.png", type: "image/png", size: 100 }] } }); });
            let attempt;
            await act(async () => { attempt = button("Upload for review").props.onClick(); void button("Upload for review").props.onClick(); });
            assert.equal(uploads, 1);
            await act(async () => { pendingUpload(); await attempt; });
            assert.equal(button("Upload for review").props.disabled, true);
            status.data = { status: "pending", items };
            await act(async () => { renderer.update(view()); });
            assert.equal(button("Upload for review"), undefined);
            await act(async () => { button("Refresh status").props.onClick(); });
            assert.equal(rechecks, 1);
            status.data = { status: "not_required", items: [] };
            await act(async () => { renderer.update(view()); });
            assert.equal(renderer.toJSON(), null);
            status.isFetching = true;
            await act(async () => { renderer.update(view()); });
            assert.ok(renderer.root.findAll(node => node.props.role === "status").some(node => node.children.join("").includes("Checking prescription requirements")));
            status.isFetching = false;
            status.isError = true;
            status.isSuccess = false;
            await act(async () => { renderer.update(view()); });
            await act(async () => { button("Retry check").props.onClick(); });
            assert.equal(rechecks, 2);
        } finally {
            if (renderer) await act(async () => { renderer.unmount(); });
        }
    } finally {
        await rm(bundle, { force: true });
    }
});
