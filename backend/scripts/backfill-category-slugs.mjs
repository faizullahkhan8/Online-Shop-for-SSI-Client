import "dotenv/config";
import mongoose from "mongoose";
import { planCategorySlugs } from "../utils/categorySlug.js";

const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => !["--dry-run", "--apply"].includes(arg))) {
    throw new Error("Use --dry-run (default) or --apply");
}

let connection;
try {
    connection = await mongoose.createConnection(process.env.MONGO_URI_ONLINE, {
        dbName: "zada_pharmacy",
        serverSelectionTimeoutMS: 5000,
    }).asPromise();
    const categoriesCollection = connection.collection("categories");
    const apply = args.includes("--apply");
    const read = session => categoriesCollection.find({}, {
        projection: { name: 1, slug: 1, parentId: 1 },
        sort: { _id: 1 },
        session,
    }).toArray();
    if (apply) await categoriesCollection.createIndex({ slug: 1 }, { unique: true, sparse: true });

    const processCategories = async session => {
        const categories = await read(session);
        const plan = planCategorySlugs(categories);
        if (apply && plan.length) {
            const result = await categoriesCollection.bulkWrite(plan.map(entry => ({
                updateOne: {
                    filter: { _id: entry._id, slug: entry.hasSlug ? entry.previous : { $exists: false } },
                    update: { $set: { slug: entry.slug } },
                },
            })), { session });
            if (result.modifiedCount !== plan.length) throw new Error("Category data changed during migration");
        }
        return { categories: categories.length, pending: apply ? 0 : plan.length, updated: apply ? plan.length : 0 };
    };
    const report = apply ? await connection.transaction(processCategories) : await processCategories();
    console.log(JSON.stringify(report));
} catch (error) {
    console.error("Category slug backfill failed.", error.code ?? error.name);
    process.exitCode = 1;
} finally {
    await connection?.close();
}
