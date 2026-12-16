import { ErrorResponse } from "./ErrorResponse.js";

export function readView(query, choices) {
    if (query.view === undefined) return null;
    if (typeof query.view !== "string" || !choices.includes(query.view)) {
        throw new ErrorResponse("Invalid response view", 400);
    }
    return query.view;
}

export function readPage(query, defaultLimit = 20, maxLimit = 100) {
    function integer(value, fallback) {
        if (value === undefined) return fallback;
        if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) {
            throw new ErrorResponse("Invalid pagination", 400);
        }
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed)) throw new ErrorResponse("Invalid pagination", 400);
        return parsed;
    }
    const page = integer(query.page, 1);
    const limit = integer(query.limit, defaultLimit);
    const skip = (page - 1) * limit;
    if (limit > maxLimit || !Number.isSafeInteger(skip)) throw new ErrorResponse("Invalid pagination", 400);
    return { page, limit, skip };
}

export function pagination({ page, limit }, total) {
    return { page, limit, total, totalPages: Math.ceil(total / limit) };
}
