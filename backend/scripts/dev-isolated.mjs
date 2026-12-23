import { randomBytes } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const host = "127.0.0.1";
const mongo = await MongoMemoryReplSet.create({
    binary: { version: "7.0.14" },
    replSet: { count: 1, ip: host },
});

try {
    Object.assign(process.env, {
        NODE_ENV: "development",
        MONGO_URI_ONLINE: mongo.getUri(),
        PORT: process.env.LOCAL_API_PORT || "3011",
        BIND_HOST: host,
        FRONTEND_URL: process.env.LOCAL_FRONTEND_URL || `http://${host}:5181`,
        ENCRYPTION_KEY: randomBytes(16).toString("hex"),
        JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
        JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
        NOTIFICATION_WORKER: "off",
        SMS_GATE_USERNAME: "",
        SMS_GATE_PASSWORD: "",
        SMS_HTTP_PROFILES_JSON: "[]",
        TWILIO_ACCOUNT_SID: "",
        TWILIO_AUTH_TOKEN: "",
        TWILIO_FROM: "",
        IMAGEKIT_PUBLIC_KEY: "",
        IMAGEKIT_PRIVATE_KEY: "",
        IMAGEKIT_URL_ENDPOINT: "",
    });

    const { connectToDB, getLocalUserModel, getLocalSettingsModel } = await import("../config/localDb.js");
    const connection = await connectToDB();
    await getLocalUserModel().create({
        name: "Local Email Admin",
        email: "demo.admin@example.test",
        password: "LocalPresentation2026!",
        role: "admin",
        isPhoneVerified: true,
    });
    await getLocalSettingsModel().create({ taxAmount: 0, shippingFee: 0 });

    const { server } = await import("../index.js");
    const close = () => server.close(async () => {
        await connection.close();
        await mongo.stop();
    });
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
} catch (error) {
    await mongo.stop();
    throw error;
}
