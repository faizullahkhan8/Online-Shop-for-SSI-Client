import { it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { create, act } from "react-test-renderer";
import { useAddressLookup } from "../src/hooks/useAddressLookup.js";
import { addressFields, validPosition, samePosition, savedRecipient, geocode, hasDeliveryAddressChanged } from "../src/utils/location.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function Harness(props) { useAddressLookup(props); return null; }

it("preserves zero coordinates and clears fields when switching saved customers", () => {
    assert.deepEqual(validPosition({ lat: "0", lng: "0" }), { lat: 0, lng: 0 });
    for (const value of [{ lat: "", lng: 0 }, { lat: 91, lng: 0 }, { lat: false, lng: 0 }, { lat: 0 }]) assert.equal(validPosition(value), null);
    assert.equal(samePosition({ lat: 0, lng: 0 }, { lat: "0", lng: "0" }), true);
    const user = savedRecipient({ name: "Second", addresses: [] });
    assert.equal(user.street, ""); assert.equal(user.phone, ""); assert.equal(user.lat, undefined);
});

it("recognizes the saved checkout address even after its missing coordinates are resolved", () => {
    const address = { street: "Main Street", addressLine2: "Unit 7", city: "Bannu", state: "Khyber Pakhtunkhwa" };
    const recipient = savedRecipient({ addresses: [address] });
    assert.equal(hasDeliveryAddressChanged(address, recipient), false);
    assert.equal(hasDeliveryAddressChanged(address, { ...recipient, lat: 32.98, lng: 70.58 }), false);
    assert.equal(hasDeliveryAddressChanged(address, { ...recipient, street: " main   street " }), false);
    assert.equal(hasDeliveryAddressChanged(address, { ...recipient, addressLine2: "Unit 8" }), true);
    assert.equal(hasDeliveryAddressChanged(address, { ...recipient, city: "Peshawar" }), true);
    assert.equal(hasDeliveryAddressChanged(undefined, recipient), true);

    const pinnedAddress = { ...address, lat: "32.98", lng: "70.58" };
    assert.equal(hasDeliveryAddressChanged(pinnedAddress, { ...recipient, lat: 32.98, lng: 70.58 }), false);
    assert.equal(hasDeliveryAddressChanged(pinnedAddress, { ...recipient, lat: 32.99, lng: 70.58 }), true);
});

it("extracts a street line separately and leaves missing delivery details empty", () => {
    const result = {
        display_name: "123 Main Street, Islamabad, Pakistan",
        address: { house_number: "123", road: "Main Street", city: "Islamabad", country: "Pakistan" },
    };
    assert.deepEqual(addressFields(result, { streetOnly: true }), {
        street: "123 Main Street", city: "Islamabad", state: "", postalCode: "", country: "Pakistan",
    });
    assert.equal(addressFields(result).street, result.display_name);
    assert.equal(addressFields({ display_name: "Islamabad", address: { city: "Islamabad" } }, { streetOnly: true }).street, "");
});

it("never geocodes over saved DB address and coordinates", async () => {
    const original = globalThis.fetch; let calls = 0, root;
    globalThis.fetch = async () => { calls++; throw new Error("must not fetch"); };
    try {
        await act(async () => { root = create(React.createElement(Harness, { position: { lat: 0, lng: 0 }, savedPosition: { lat: 0, lng: 0 }, text: "My exact apartment", savedText: "My exact apartment", lookupSavedAddress: true, onPosition: () => assert.fail(), onAddress: () => assert.fail() })); });
        await act(async () => { await pause(1600); });
        assert.equal(calls, 0);
    } finally { await act(async () => root?.unmount()); globalThis.fetch = original; }
});

it("looks up a legacy saved address with missing coordinates using the full address and preserves its text", async () => {
    const original = globalThis.fetch, requests = []; let root, selected;
    globalThis.fetch = async url => {
        requests.push(new URL(url).searchParams.get("q"));
        return { ok: true, json: async () => [{ lat: "32.98", lon: "70.58" }] };
    };
    function SavedAddress() {
        const [position, setPosition] = React.useState(null);
        useAddressLookup({ position, text: "Main Street", savedText: "Main Street", savedPosition: {},
            searchText: "Main Street, Bannu, Pakistan", lookupSavedAddress: true,
            onPosition: pin => { selected = pin; setPosition(pin); }, onAddress: () => assert.fail("Saved address must be retained") });
        return null;
    }
    try {
        await act(async () => { root = create(React.createElement(SavedAddress)); });
        await act(async () => { await pause(1600); });
        await act(async () => { await pause(1100); });
        assert.deepEqual(requests, ["Main Street, Bannu, Pakistan"]);
        assert.deepEqual(selected, { lat: 32.98, lng: 70.58 });
    } finally { await act(async () => root?.unmount()); globalThis.fetch = original; }
});

it("ignores an old reverse result after the pin changes, even if transport ignores abort", async () => {
    const original = globalThis.fetch, requests = [], addresses = []; let root;
    globalThis.fetch = () => new Promise(resolve => requests.push(resolve));
    const props = { text: "", onPosition: () => {}, onAddress: data => addresses.push(data.display_name) };
    try {
        await act(async () => { root = create(React.createElement(Harness, { ...props, position: { lat: 1, lng: 1 } })); });
        await act(async () => { await pause(1100); });
        await act(async () => { root.update(React.createElement(Harness, { ...props, position: { lat: 2, lng: 2 } })); });
        await act(async () => { await pause(1100); });
        await act(async () => { requests[1]({ ok: true, json: async () => ({ display_name: "New pin" }) }); });
        await act(async () => { requests[0]({ ok: true, json: async () => ({ display_name: "Old pin" }) }); });
        assert.deepEqual(addresses, ["New pin"]);
    } finally { await act(async () => root?.unmount()); globalThis.fetch = original; }
});

it("keeps manual edits made while reverse lookup is in flight", async () => {
    const original = globalThis.fetch; let resolve, root; const addresses = [];
    globalThis.fetch = () => new Promise(done => { resolve = done; });
    const props = { position: { lat: 3, lng: 3 }, onPosition: () => {}, onAddress: data => addresses.push(data) };
    try {
        await act(async () => { root = create(React.createElement(Harness, { ...props, text: "" })); });
        await act(async () => { await pause(1100); });
        await act(async () => { root.update(React.createElement(Harness, { ...props, text: "My manually entered address" })); });
        await act(async () => { resolve({ ok: true, json: async () => ({ display_name: "Provider address" }) }); });
        assert.deepEqual(addresses, []);
    } finally { await act(async () => root?.unmount()); globalThis.fetch = original; }
});

it("treats rate limits, empty results and invalid coordinates as lookup failures", async () => {
    await assert.rejects(() => geocode("search", "address", undefined, async () => ({ ok: false })), /unavailable/);
    assert.equal(await geocode("search", "address", undefined, async () => ({ ok: true, json: async () => [] })), null);
    assert.equal(await geocode("search", "address", undefined, async () => ({ ok: true, json: async () => [{ lat: "999", lon: "0" }] })), null);
});

it("forward lookup updates the pin without reverse lookup overwriting typed apartment details", async () => {
    const original = globalThis.fetch; let calls = 0, root, selected;
    globalThis.fetch = async () => { calls++; return { ok: true, json: async () => [{ lat: "0", lon: "0" }] }; };
    function TypedAddress() {
        const [position, setPosition] = React.useState(null);
        useAddressLookup({ position, text: "Apartment 7, exact street", onPosition: pin => { selected = pin; setPosition(pin); }, onAddress: () => assert.fail("Typed address must be retained") });
        return null;
    }
    try {
        await act(async () => { root = create(React.createElement(TypedAddress)); });
        await act(async () => { await pause(1600); });
        await act(async () => { await pause(1100); });
        assert.deepEqual(selected, { lat: 0, lng: 0 }); assert.equal(calls, 1);
    } finally { await act(async () => root?.unmount()); globalThis.fetch = original; }
});
