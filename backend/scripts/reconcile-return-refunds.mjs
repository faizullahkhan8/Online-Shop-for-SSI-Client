import "dotenv/config";
import mongoose from "mongoose";
import { connectToDB } from "../config/localDb.js";
import { reconcileLegacyReturnRefunds } from "../services/legacyReturnRefunds.js";

const [mode = "--dry-run", orderId, ...extra] = process.argv.slice(2);
const apply = mode === "--apply";
if (!(["--dry-run", "--apply"].includes(mode)) || extra.length ||
    (orderId !== undefined && !/^[a-f\d]{24}$/i.test(orderId)) || (apply && !orderId)) {
    throw new Error("Use --dry-run [orderId] or --apply <orderId>.");
}

mongoose.set("autoCreate", false);
mongoose.set("autoIndex", false);
let connection;
try {
    connection = await connectToDB();
    console.log(JSON.stringify(await reconcileLegacyReturnRefunds({ apply, orderId })));
} catch (error) {
    console.error("Return refund reconciliation failed:", error.name);
    process.exitCode = 1;
} finally {
    await connection?.close();
}
