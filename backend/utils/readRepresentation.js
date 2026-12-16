import { ErrorResponse } from "./ErrorResponse.js";

export function readView(query, choices) {
    if (query.view === undefined) return null;
    if (typeof query.view !== "string" || !choices.includes(query.view)) {
        throw new ErrorResponse("Invalid response view", 400);
    }
    return query.view;
}
