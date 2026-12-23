export function profileAddresses(addresses) {
    if (!Array.isArray(addresses)) throw new Error("Addresses must be a list");
    return addresses.map(address => {
        if (!address || typeof address !== "object" || Array.isArray(address)) throw new Error("Invalid address");
        const result = {};
        for (const field of ["street", "addressLine2", "city", "state", "postalCode", "country"]) {
            if (address[field] !== undefined && typeof address[field] !== "string") throw new Error(`Invalid address ${field}`);
            result[field] = address[field] || "";
        }
        for (const [field, maximum] of [["lat", 90], ["lng", 180]]) {
            if (address[field] === undefined || address[field] === null || address[field] === "") continue;
            if (!["number", "string"].includes(typeof address[field])) throw new Error(`Invalid address ${field}`);
            const value = Number(address[field]);
            if (!Number.isFinite(value) || Math.abs(value) > maximum) throw new Error(`Invalid address ${field}`);
            result[field] = value;
        }
        if ((result.lat === undefined) !== (result.lng === undefined)) throw new Error("Both latitude and longitude are required");
        return result;
    });
}

const addressFields = ["street", "addressLine2", "city", "state", "postalCode", "country"];
const normalizeAddressField = value => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

export function sameDeliveryAddress(saved, recipient) {
    return Boolean(saved?.street && recipient?.street && addressFields.every(
        field => normalizeAddressField(saved[field]) === normalizeAddressField(recipient[field]),
    ));
}

export function deliveryCoordinates(address) {
    const { lat, lng } = address || {};
    if (typeof lat !== "number" || typeof lng !== "number" ||
        !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
}

export async function recoverDeliveryCoordinates(Order, userId, address) {
    if (!Order || !address?.street || !address.city || deliveryCoordinates(address)) return null;
    const fields = Object.fromEntries(addressFields.map(field => [
        `recipient.${field}`, address[field] || { $in: ["", null] },
    ]));
    const pins = await Order.aggregate([
        { $match: { userId, isDeleted: { $ne: true }, status: { $ne: "cancelled" }, ...fields,
            "recipient.lat": { $type: "number", $gte: -90, $lte: 90 },
            "recipient.lng": { $type: "number", $gte: -180, $lte: 180 } } },
        { $group: { _id: { lat: "$recipient.lat", lng: "$recipient.lng" } } },
        { $limit: 2 },
    ]);
    return pins.length === 1 ? deliveryCoordinates(pins[0]._id) : null;
}
