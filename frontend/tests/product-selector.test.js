import { it } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createElement, useState } from "react";
import { act, create } from "react-test-renderer";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

it("selects and deselects only the loaded page and protects selections during filter changes", async t => {
    const bundle = await build({
        entryPoints: [resolve("src/Components/Admin/ProductSelector.jsx")],
        bundle: true,
        platform: "node",
        format: "esm",
        jsx: "automatic",
        write: false,
        plugins: [{
            name: "product-picker-fixtures",
            setup(plugin) {
                plugin.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, args => ({
                    path: args.kind === "require-call"
                        ? require.resolve(args.path)
                        : pathToFileURL(require.resolve(args.path)).href,
                    external: true,
                }));
                plugin.onResolve({ filter: /api\/hooks\/(product|category)\.api$/ }, args => ({
                    path: args.path, namespace: "fixtures",
                }));
                plugin.onLoad({ filter: /category/, namespace: "fixtures" }, () => ({
                    contents: "export const useGetAllCategories = () => ({ data: { categories: [] } });",
                }));
                plugin.onLoad({ filter: /product/, namespace: "fixtures" }, () => ({
                    contents: `
                        const product = id => ({ _id: id, name: id, price: 25 });
                        const getAllProducts = async ({ page, search }) => ({
                            success: true,
                            products: (search ? ["B"] : page === 1 ? ["A", "B"] : ["C", "D"]).map(product),
                            totalPages: search ? 1 : 2,
                        });
                        export const useGetAllProducts = () => ({ getAllProducts });
                    `,
                }));
            },
        }],
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    });
    const folder = await mkdtemp(join(tmpdir(), "zada-product-picker-"));
    let renderer;
    try {
        t.mock.timers.enable({ apis: ["setTimeout"] });
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        const file = join(folder, "selector.mjs");
        await writeFile(file, bundle.outputFiles[0].text);
        const { default: ProductSelector } = await import(pathToFileURL(file).href);
        let picked;
        const Harness = () => {
            const [products, setProducts] = useState([{ _id: "C", name: "C", price: 25 }]);
            picked = products.map(product => product._id);
            return createElement(ProductSelector, { selectedProducts: products, onChange: setProducts });
        };
        const advance = () => act(async () => { t.mock.timers.tick(300); });
        const button = label => renderer.root.findAllByType("button").find(node => node.children.includes(label));
        const click = label => act(() => button(label).props.onClick());
        const select = "Select All on Page";
        const deselect = "Deselect All on Page";

        await act(() => { renderer = create(createElement(Harness)); });
        assert.equal(button(deselect).props.disabled, true);
        await advance();
        await click(select);
        assert.deepEqual(picked, ["C", "A", "B"]);
        assert.equal(button(select).props.disabled, true);
        await click(deselect);
        assert.deepEqual(picked, ["C"]);
        assert.equal(button(deselect).props.disabled, true);

        await click(select);
        await click("Next");
        assert.equal(button(deselect).props.disabled, true);
        await click(deselect);
        assert.deepEqual(picked, ["C", "A", "B"]);
        await advance();
        await click(deselect);
        assert.deepEqual(picked, ["A", "B"]);
        const search = renderer.root.findByProps({ "aria-label": "Search products by name" });
        await act(() => search.props.onChange({ target: { value: "B" } }));
        assert.equal(button(deselect).props.disabled, true);
        await advance();
        await click(deselect);
        assert.deepEqual(picked, ["A"]);
    } finally {
        if (renderer) await act(() => renderer.unmount());
        delete globalThis.IS_REACT_ACT_ENVIRONMENT;
        await rm(folder, { recursive: true, force: true });
    }
});
