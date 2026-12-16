import assert from "node:assert/strict";
import { once } from "node:events";
import { it } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { MongoMemoryServer } from "mongodb-memory-server";
import * as db from "../config/localDb.js";
import { generateToken } from "../utils/jwt.js";
import router from "../routers/menu.router.js";
import collectionRouter from "../routers/productCollection.router.js";

it("keeps ordered collection placements separate from categories and respects collection visibility", async () => {
    const mongo = await MongoMemoryServer.create({ binary: { version: "7.0.14" } });
    let server;
    try {
        process.env.MONGO_URI_ONLINE = mongo.getUri();
        process.env.JWT_ACCESS_SECRET = "menu-test-access-secret";
        process.env.JWT_REFRESH_SECRET = "menu-test-refresh-secret";
        await db.connectToDB();

        const User = db.getLocalUserModel();
        const [admin, customer] = await User.create(["admin", "user"].map(role => ({
            name: role, email: role + "@example.test", password: "isolated-menu-test", role,
        })));
        const categoryDocument = await db.getLocalCategoryModel().create({ name: "Skin Care", slug: "skin-care" });
        const products = await db.getLocalProductModel().create([
            { name: "Cream", price: 300, category: categoryDocument._id, stock: 2, lowStock: 1 },
            { name: "Lotion", price: 200, category: categoryDocument._id, stock: 2, lowStock: 1 },
            { name: "Unrelated", price: 50, category: categoryDocument._id, stock: 2, lowStock: 1 },
        ]);
        const Collection = db.getLocalProductCollectionModel();
        const [first, second, restricted] = await Collection.create([
            { title: "First collection", slug: "first-collection", visibility: "discoverable", productIds: [products[1]._id, products[0]._id] },
            { title: "Second collection", slug: "second-collection", visibility: "discoverable" },
            { title: "Private collection", slug: "private-collection", visibility: "link" },
        ]);

        const app = express();
        app.use(express.json(), cookieParser());
        app.use("/menus", router);
        app.use("/collections", collectionRouter);
        app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
        server = app.listen(0, "127.0.0.1");
        await once(server, "listening");
        async function send(path = "", method = "GET", body, user) {
            const headers = { "Content-Type": "application/json" };
            if (user) headers.Cookie = "accessToken=" + generateToken(user, 90, process.env.JWT_ACCESS_SECRET);
            const response = await fetch("http://127.0.0.1:" + server.address().port + "/menus" + path, {
                method, headers, body: body && JSON.stringify(body),
            });
            return { status: response.status, ...await response.json() };
        }
        const placement = (collection, order = 0) => ({ type: "COLLECTION", collectionId: String(collection._id), order });

        assert.equal((await send("/admin")).status, 401);
        assert.equal((await send("/admin", "GET", undefined, customer)).status, 401);
        assert.equal((await send("", "POST", placement(first), customer)).status, 401);
        assert.equal((await send("", "POST", placement(restricted), admin)).status, 400);

        const category = await send("", "POST", {
            title: "Skin care", type: "CATEGORY", link: "/products?category=" + categoryDocument._id,
        }, admin);
        const a = await send("", "POST", { ...placement(first, 1), link: "/incorrect-link" }, admin);
        const b = await send("", "POST", { ...placement(second, 0), title: "Featured" }, admin);
        assert.equal(a.status, 201);
        assert.equal(a.menu.title, "First collection");
        assert.equal(a.menu.link, "/collections/first-collection");
        assert.equal((await send("", "POST", { title: "Child", link: "/products", parentId: a.menu._id }, admin)).status, 400);

        const initial = await send();
        assert.equal(category.status, 201);
        assert.deepEqual(initial.menus.map(item => item.link), ["/categories/skin-care"]);
        const collectionUrl = "http://127.0.0.1:" + server.address().port + a.menu.link;
        const collection = await (await fetch(collectionUrl)).json();
        assert.deepEqual(collection.products.map(product => product.name), ["Lotion", "Cream"]);
        assert.deepEqual(collection.categories, [{ value: String(categoryDocument._id), label: "skin care" }]);
        const filtered = await (await fetch(collectionUrl + "?search=Cream")).json();
        assert.deepEqual(filtered.products.map(product => product.name), ["Cream"]);
        assert.deepEqual(initial.collections.map(item => item.title), ["Featured", "First collection"]);
        assert.equal(initial.collections[0].collectionId, undefined);

        for (const visibility of ["draft", "link"]) {
            await Collection.updateOne({ _id: second._id }, { visibility });
            assert.deepEqual((await send()).collections.map(item => item.title), ["First collection"]);
            const editor = await send("/admin", "GET", undefined, admin);
            const hidden = editor.collections.find(item => item._id === b.menu._id);
            assert.equal(hidden.isVisible, false);
            assert.equal(hidden.link, "");
            assert.equal(hidden.order, 0);
        }

        assert.equal((await send("/" + b.menu._id, "PUT", { title: "Staff picks" }, admin)).status, 200);
        await Collection.updateOne({ _id: second._id }, { visibility: "discoverable" });
        assert.deepEqual((await send()).collections.map(item => item.title), ["Staff picks", "First collection"]);
        assert.equal((await send("/" + b.menu._id, "PUT", { order: 2 }, admin)).status, 200);
        assert.deepEqual((await send()).collections.map(item => item.title), ["First collection", "Staff picks"]);
        assert.equal((await send("/" + b.menu._id, "DELETE", undefined, admin)).status, 200);
        assert.ok(await Collection.findById(second._id));
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        if (db.getLocalMenuModel()) await db.getLocalMenuModel().db.close();
        await mongo.stop();
    }
});
