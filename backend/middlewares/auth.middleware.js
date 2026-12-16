import { getLocalUserModel } from "../config/localDb.js";
import { accessSessionCookie, readSessionCookie, sessionExpired } from "../utils/jwt.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import expressAsyncHandler from "express-async-handler";

async function requestSession(User, cookies) {
    const access = readSessionCookie(cookies?.accessToken, "access");
    const refresh = access ? null : readSessionCookie(cookies?.refreshToken, "refresh");
    const token = access || refresh;
    if (!token) return null;

    const user = await User.findById(token.id);
    if (!user || token.version !== (user.sessionVersion || 0)) return null;
    return { user, refresh };
}

export const isAuth = expressAsyncHandler(async (req, res, next) => {
    const User = getLocalUserModel();
    if (!User) return next(new ErrorResponse("User model not found", 404));

    const session = await requestSession(User, req.cookies);
    if (!session || (session.refresh && !accessSessionCookie(res, session.user, session.refresh.exp))) {
        return next(sessionExpired());
    }

    req.user = session.user;
    next();
});

export const optionalAuth = expressAsyncHandler(async (req, res, next) => {
    const User = getLocalUserModel();
    if (!User) return next();

    const session = await requestSession(User, req.cookies);
    if (session) req.user = session.user;
    next();
});

export const authorize = (role = []) =>
    expressAsyncHandler(async (req, res, next) => {
        const roles = Array.isArray(role) ? role : [role];
        if (!roles.includes(req.user?.role)) {
            return next(new ErrorResponse("Unauthorized", 401));
        }
        return next();
    });

export const authorizeUserAccess = (req, res, next) => {
    if (req.user?.role === "admin" || String(req.user?._id) === req.params.id) {
        return next();
    }
    return next(new ErrorResponse("Not authorized to access this account", 403));
};
