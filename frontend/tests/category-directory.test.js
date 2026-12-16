import assert from "node:assert/strict";
import test from "node:test";
import {
    buildCategoryDirectory,
    categoryBrowsePath,
    categoryCardPath,
    findCategoryTrail,
    categoryProductsPath,
    searchCategoryDirectory,
} from "../src/utils/categoryDirectory.js";
import { readCatalogFilters } from "../src/utils/catalogFilters.js";

test("category directory displays searchable active branches and links to the existing catalog filter", () => {
    const directory = buildCategoryDirectory([
        { _id: "snacks", name: "Snacks" },
        { _id: "health", name: "Health" },
        { _id: "chips", name: "Chips", parentId: { _id: "snacks" } },
        { _id: "potato", name: "Potato Chips", parentId: "chips" },
        { _id: "hidden", name: "Hidden", isActive: false },
        { _id: "hidden-chips", name: "Hidden Chips", parentId: "hidden" },
        { _id: "orphan", name: "Orphan Chips", parentId: "missing" },
    ]);

    assert.deepEqual(directory.map(category => category.name), ["Health", "Snacks"]);
    assert.deepEqual(directory[1].children.map(category => category.name), ["Chips"]);
    assert.deepEqual(searchCategoryDirectory(directory, "  cHiPs ").map(category => [category.name, category.parentName]), [
        ["Chips", "Snacks"],
        ["Potato Chips", "Chips"],
    ]);
    assert.equal(searchCategoryDirectory(directory, "no match").length, 0);
    const trail = findCategoryTrail(directory, "potato");
    assert.deepEqual(trail.map(category => category._id), ["snacks", "chips", "potato"]);
    assert.equal(categoryBrowsePath(), "/categories");
    assert.equal(categoryCardPath(trail[0]), "/categories?parent=snacks");
    assert.equal(categoryCardPath(trail[1]), "/categories?parent=chips");
    assert.equal(categoryCardPath(trail[2]), "/products?category=potato");
    assert.equal(categoryProductsPath(trail[1]._id), "/products?category=chips");
    assert.deepEqual(findCategoryTrail(directory, "hidden-chips"), []);
    assert.deepEqual(findCategoryTrail(directory, "missing"), []);
    assert.deepEqual(searchCategoryDirectory(trail[0].children, "health"), []);
    assert.deepEqual(readCatalogFilters(new URL(categoryProductsPath("chips"), "https://example.test").searchParams).category, ["chips"]);
});

test("displays title-case labels while preserving the saved names and links", () => {
    const parent = { _id: "care", name: "otc & health needs" };
    const child = { _id: "family", name: "children's first-aid", parentId: "care" };
    const [category] = buildCategoryDirectory([parent, child]);

    assert.equal(category.name, "OTC & Health Needs");
    assert.equal(category.children[0].name, "Children's First-Aid");
    assert.equal(category.children[0].parentName, "OTC & Health Needs");
    assert.equal(parent.name, "otc & health needs");
    assert.equal(categoryCardPath(category), "/categories?parent=care");
    assert.equal(categoryCardPath(category.children[0]), "/products?category=family");
    assert.equal(searchCategoryDirectory([category], "children's")[0]._id, "family");
});
