import { it } from "node:test";
import assert from "node:assert/strict";
import { checkoutShippingFee, deliveryDistanceKm, isWithinFreeDeliveryRadius } from "../src/utils/shippingRadius.js";
import { calculateOrderCharges } from "../../backend/utils/orderPricing.js";

it("matches the server radius decision at zero, inside, exact boundary and outside", () => {
    const config = { freeDeliveryEnabled: true, freeDeliveryRadiusKm: 3, freeDeliveryCities: ["Bannu"], storeLocation: { lat: 0, lng: 0 } };
    for (const km of [0, 2.999, 3, 3.001, 4, 100]) {
        const destination = { lat: km * 180 / (6371 * Math.PI), lng: 0, city: "Bannu District" };
        assert.ok(Math.abs(deliveryDistanceKm(config.storeLocation, destination) - km) < 1e-9);
        assert.equal(isWithinFreeDeliveryRadius(config, destination), calculateOrderCharges({ shippingFee: 150, advancedShipping: config }, 100, destination).shippingFee === 0);
    }
    config.freeDeliveryRadiusKm = 5;
    assert.equal(isWithinFreeDeliveryRadius(config, { lat: 0.04, lng: 0, city: "Bannu" }), true);
    for (const city of ["Karachi", "Ban", ""]) {
        const destination = { lat: 0, lng: 0, city };
        assert.equal(isWithinFreeDeliveryRadius(config, destination), false);
        assert.equal(calculateOrderCharges({ shippingFee: 150, advancedShipping: config }, 100, destination).shippingFee, 150);
    }
});
it("does not advertise free delivery for disabled, missing or invalid radius inputs", () => {
    const config = { freeDeliveryEnabled: true, freeDeliveryRadiusKm: 3, freeDeliveryCities: ["Bannu"], storeLocation: { lat: 0, lng: 0 } };
    for (const pin of [null, {}, { lat: 91, lng: 0 }]) assert.equal(isWithinFreeDeliveryRadius(config, pin), false);
    const destination = { lat: 0, lng: 0, city: "Bannu" };
    for (const radius of [0, -1, "", Infinity, NaN]) assert.equal(isWithinFreeDeliveryRadius({ ...config, freeDeliveryRadiusKm: radius }, destination), false);
    assert.equal(isWithinFreeDeliveryRadius({ ...config, freeDeliveryEnabled: false }, destination), false);
    assert.equal(isWithinFreeDeliveryRadius({ ...config, freeDeliveryCities: [] }, destination), true);
});

it("calculates the current checkout shipping amount with the backend rules", () => {
    const destination = { city: "Islamabad District", lat: 33.701, lng: 73 };
    const configs = [
        { calculationMethod: "flat" },
        { calculationMethod: "percentage", percentageRate: 12.5 },
        { calculationMethod: "city_based", cityRates: [{ city: "Islam", fee: 75 }, { city: "Islamabad", fee: 200 }] },
        { calculationMethod: "distance", distanceRatePerKm: 100, storeLocation: { lat: 33.7, lng: 73 } },
        { calculationMethod: "flat", conditionalOverride: { enabled: true, operator: "greater_than", orderValueThreshold: 1000, overrideFee: 25 } },
        { calculationMethod: "flat", freeDeliveryEnabled: true, storeLocation: { lat: 33.7, lng: 73 }, freeDeliveryRadiusKm: 3 },
    ];
    for (const advancedShipping of configs) {
        for (const shippingMethod of ["standard", "pickup"]) {
            const settings = { shippingMethod, shippingFee: 150, advancedShipping };
            assert.equal(checkoutShippingFee(settings, 1200, destination), calculateOrderCharges(settings, 1200, destination).shippingFee);
        }
    }
    const settings = { shippingFee: 150, advancedShipping: configs.at(-1) };
    assert.equal(checkoutShippingFee(settings, 1200, { city: "Islamabad" }), null);
    assert.equal(checkoutShippingFee(settings, 1200, destination), 0);
    assert.equal(checkoutShippingFee(settings, 1200, { ...destination, lat: 34 }), 150);
});
