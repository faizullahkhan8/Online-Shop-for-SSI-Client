import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { useDebouncedSearch, useSlowSearch } from "../src/hooks/useCatalogSearch.js";

test("debounces storefront typing, cancels prior terms, and delays the pending indicator", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const submitted = [];
    const commit = value => submitted.push(value);
    const render = ({ draft = "", applied = "", pending = false, enabled = true } = {}) =>
        createElement(SearchState, { draft, applied, pending, enabled });
    function SearchState({ draft, applied, pending, enabled }) {
        useDebouncedSearch(draft, applied, commit, enabled);
        return createElement("output", null, useSlowSearch(pending) ? "Updating" : "Ready");
    }
    let renderer;
    const update = props => act(() => { renderer.update(render(props)); });
    const advance = ms => act(() => { t.mock.timers.tick(ms); });
    const indicator = () => renderer.root.findByType("output").children[0];
    try {
        await act(() => { renderer = create(render()); });
        await update({ draft: "Che" });
        await advance(250);
        await update({ draft: "Cheetoz" });
        await advance(349);
        assert.deepEqual(submitted, []);
        await advance(1);
        assert.deepEqual(submitted, ["Cheetoz"]);

        await update({ draft: "Cheetos", applied: "Cheetoz" });
        await advance(200);
        await update({ draft: "Cheetos", applied: "Cheetos", pending: true });
        await advance(499);
        assert.equal(indicator(), "Ready");
        assert.deepEqual(submitted, ["Cheetoz"]);
        await advance(1);
        assert.equal(indicator(), "Updating");

        await update({ draft: "Pack", applied: "Cheetos", enabled: false });
        await advance(600);
        assert.equal(indicator(), "Ready");
        assert.deepEqual(submitted, ["Cheetoz"]);

        await update({ draft: "Pack", applied: "Cheetos" });
        await advance(150);
        await update({ pending: true });
        await advance(350);
        await update();
        await advance(250);
        assert.equal(indicator(), "Ready");
        assert.deepEqual(submitted, ["Cheetoz"]);
    } finally {
        if (renderer) await act(() => { renderer.unmount(); });
        delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    }
});
