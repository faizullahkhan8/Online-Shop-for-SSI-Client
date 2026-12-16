import jwt from "jsonwebtoken";
import { ErrorResponse } from "./ErrorResponse.js";

const ACCESS_SECONDS = 15 * 60;
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const nowInSeconds = () => Math.floor(Date.now() / 1000);

export const generateToken = (user, expiresIn, JWT_SECRET, issuedAt = nowInSeconds()) => {
    return jwt.sign({
        id: user._id,
        name: user.name,
        email: user.email,
        version: user.sessionVersion || 0,
        iat: issuedAt,
        kind: JWT_SECRET === process.env.JWT_REFRESH_SECRET ? "refresh" : "access"
    }, JWT_SECRET, {
        expiresIn
    })
}

export const verifyToken = (token, JWT_SECRET) => {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    const kind = JWT_SECRET === process.env.JWT_REFRESH_SECRET ? "refresh" : "access";
    if (payload.kind !== kind || !Number.isInteger(payload.version) || !Number.isInteger(payload.exp)
        || typeof payload.id !== "string" || !/^[a-f0-9]{24}$/i.test(payload.id)) {
        throw new Error("Invalid session token");
    }
    return payload;
}

const cookieAttributes = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
});

export const setCookie = (res, token, maxAge, name) => {
    res.cookie(name, token, { ...cookieAttributes(), maxAge });
};

export function accessSessionCookie(res, user, sessionExpiresAt) {
    const issuedAt = nowInSeconds();
    const lifetime = Math.min(ACCESS_SECONDS, sessionExpiresAt - issuedAt);
    if (lifetime <= 0) return false;
    const token = generateToken(user, lifetime, process.env.JWT_ACCESS_SECRET, issuedAt);
    res.set("Cache-Control", "private, no-store");
    setCookie(res, token, lifetime * 1000, "accessToken");
    return true;
}

export function startSession(res, user) {
    const issuedAt = nowInSeconds();
    const refresh = generateToken(user, SESSION_SECONDS, process.env.JWT_REFRESH_SECRET, issuedAt);
    setCookie(res, refresh, SESSION_SECONDS * 1000, "refreshToken");
    accessSessionCookie(res, user, issuedAt + SESSION_SECONDS);
}

export function clearSessionCookies(res) {
    res.set("Cache-Control", "private, no-store");
    res.clearCookie("refreshToken", cookieAttributes());
    res.clearCookie("accessToken", cookieAttributes());
}

export function readSessionCookie(token, type) {
    if (!token) return null;
    try {
        return verifyToken(token, type === "refresh" ? process.env.JWT_REFRESH_SECRET : process.env.JWT_ACCESS_SECRET);
    } catch {
        return null;
    }
}

export function sessionExpired() {
    return Object.assign(new ErrorResponse("Session expired. Please sign in again.", 401), { code: "SESSION_EXPIRED" });
}
