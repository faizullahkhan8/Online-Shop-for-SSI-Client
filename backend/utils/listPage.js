import { ErrorResponse } from "./ErrorResponse.js";

export function listPage({ page = "1", limit = "20" }, total) {
    if (typeof page !== "string" || !/^[1-9]\d{0,8}$/.test(page) ||
        typeof limit !== "string" || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
        throw new ErrorResponse("Use a positive page number and a page size from 1 to 100.", 400);
    }
    const size = Number(limit);
    const totalPages = Math.max(1, Math.ceil(total / size));
    return { page: Math.min(Number(page), totalPages), limit: size, total, totalPages };
}

export function statusFilter(status, allowed) {
    if (status === undefined || status === "") return {};
    if (!allowed.includes(status)) throw new ErrorResponse("Invalid status filter.", 400);
    return { status };
}

export async function findListPage(model, filter, query) {
    listPage(query, 0); // Validate before querying the database.
    const pagination = listPage(query, await model.countDocuments(filter));
    const records = model.find(filter).sort({ createdAt: -1, _id: -1 })
        .skip((pagination.page - 1) * pagination.limit).limit(pagination.limit).lean();
    return { records, pagination };
}
