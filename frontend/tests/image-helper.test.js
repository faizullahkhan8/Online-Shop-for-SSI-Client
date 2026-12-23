import assert from "node:assert/strict";
import { it } from "node:test";
import { build } from "esbuild";

const endpoint = "https://ik.imagekit.io/example/store";
const bundle = await build({
    entryPoints: ["src/utils/imageHelper.js"], bundle: true, write: false, format: "esm",
    define: { "import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT": JSON.stringify(endpoint) },
});
const { getImageUrl, getSizedImage } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

it("resolves stored uploads through ImageKit and keeps absolute URLs and local assets intact", () => {
    assert.equal(getImageUrl("/products/example.jpg"), `${endpoint}/products/example.jpg`);
    assert.equal(getImageUrl("/homepage/example.jpg"), `${endpoint}/homepage/example.jpg`);
    const absolute = "https://ik.imagekit.io/example/products/other.jpg?ik-s=signed";
    assert.deepEqual(getSizedImage(absolute, "product", [240]), { src: absolute });
    assert.deepEqual(getSizedImage("/assets/images/zada-logo.webp", "product", [240]), { src: "/assets/images/zada-logo.webp" });
    const resized = getSizedImage("/products/example.jpg", "product", [240, 480], "50vw");
    assert.equal(new URL(resized.src).searchParams.get("tr"), "w-240,q-75,c-at_max");
    assert.match(resized.srcSet, /w-480/);
});
