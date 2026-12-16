import { Router } from "express";
import { listMedicineNames, searchMedicineNames } from "../services/medicineDirectory.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { readPage } from "../utils/readRepresentation.js";

const router = Router();

function sendMedicineNames(res, medicines) {
    res.set("Cache-Control", "no-store");
    if (medicines === null) return res.status(503).json({ success: false, message: "Medicine directory unavailable" });
    return res.json({ medicines });
}

router.get("/export", async (req, res) => {
    if (Object.keys(req.query).length) throw new ErrorResponse("Medicine export takes no query parameters", 400);
    return sendMedicineNames(res, await listMedicineNames());
});

router.get("/", async (req, res) => {
    const { q = "", limit: size } = req.query;
    if (typeof q !== "string" || q.length > 80 || /\p{Cc}/u.test(q)
        || Object.keys(req.query).some(parameter => !["q", "limit"].includes(parameter))) {
        throw new ErrorResponse("Invalid medicine search", 400);
    }
    const { limit } = readPage({ limit: size }, 15, 15);
    return sendMedicineNames(res, await searchMedicineNames(q.trim(), limit));
});

export default router;
