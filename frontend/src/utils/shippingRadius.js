import { validPosition } from "./location.js";

export const normalizeShippingCity = city => String(city || "").normalize("NFKC").toLowerCase()
    .replace(/\s+/g, " ").trim().replace(/(?: (?:division|district|city|tehsil))+$/, "");

export function deliveryDistanceKm(store, destination) {
    store = validPosition(store);
    destination = validPosition(destination);
    if (!store || !destination) return null;
    const radians = degrees => Number(degrees) * Math.PI / 180;
    const a = Math.sin(radians(destination.lat - store.lat) / 2) ** 2 +
        Math.cos(radians(store.lat)) * Math.cos(radians(destination.lat)) * Math.sin(radians(destination.lng - store.lng) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function isWithinFreeDeliveryRadius(config, destination) {
    if (!config?.freeDeliveryEnabled) return false;
    const city = normalizeShippingCity(destination?.city);
    if (config.freeDeliveryCities?.length && (!city || !config.freeDeliveryCities.some(entry => normalizeShippingCity(entry) === city))) return false;
    const radius = Number(config.freeDeliveryRadiusKm ?? 3);
    const distance = deliveryDistanceKm(config.storeLocation, destination);
    return Number.isFinite(radius) && radius >= 0.01 && distance !== null && distance <= radius + 1e-9;
}

// Keep the displayed amount and checkout payload derived from the current pin
// and the same shipping rules used by the server.
export function checkoutShippingFee({ shippingFee, shippingMethod, advancedShipping: config }, subtotal, destination) {
    if (shippingMethod === "pickup") return 0;
    const radiusEnabled = Boolean(config?.freeDeliveryEnabled);
    const distance = config?.calculationMethod === "distance" || radiusEnabled
        ? deliveryDistanceKm(config.storeLocation, destination) : null;
    if ((config?.calculationMethod === "distance" || radiusEnabled) && distance === null) return null;

    let fee = Number(shippingFee) || 0;
    if (config?.calculationMethod === "distance") fee = distance * (Number(config.distanceRatePerKm) || 0);
    if (config?.calculationMethod === "percentage") fee = subtotal * (Number(config.percentageRate) || 0) / 100;
    if (config?.calculationMethod === "city_based") {
        const city = normalizeShippingCity(destination.city);
        const rule = city && config.cityRates?.find(entry => normalizeShippingCity(entry.city) === city);
        if (rule) fee = Number(rule.fee);
    }
    const override = config?.conditionalOverride;
    if (override?.enabled) {
        const threshold = Number(override.orderValueThreshold) || 0;
        if ((override.operator === "greater_than" && subtotal > threshold) ||
            (override.operator === "less_than" && subtotal < threshold)) fee = Number(override.overrideFee) || 0;
    }
    if (isWithinFreeDeliveryRadius(config, destination)) return 0;
    return Math.round(fee);
}
