import { readView, readPage, pagination } from "../utils/readRepresentation.js";
import { searchCatalog } from "../services/catalogSearch.js";
import { safeError } from "../utils/safeLog.js";
import asyncHandler from "express-async-handler";
import {
    getLocalUserModel,
    getLocalOrderModel,
    getLocalWishlistModel,
    getLocalProductModel,
} from "../config/localDb.js";
import { accessSessionCookie, clearSessionCookies, readSessionCookie, sessionExpired, startSession } from "../utils/jwt.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { deleteImageKitFile } from "../utils/DeleteFileImageKit.js";
import { emailAddress, readEmailSettings } from "../services/email/emailSettings.js";
import { deliverNotification, notificationRule } from "../services/notificationRules.js";
import { disconnectUserSockets } from "../config/socket.js";
import { accountRoles, staffRoles } from "../utils/staffRoles.js";
import { prepareBusinessRecords, recordEvent } from "../services/businessRecords.js";
import { randomUUID } from "node:crypto";

import { profileAddresses, recoverDeliveryCoordinates } from "../utils/profileAddresses.js";

import { generateOTP, hashOTP, matchesOTP } from "../utils/otp.js";
import { normalizePhone } from "../services/sms/config.js";

const pendingRegistration = { role: "user", isPhoneVerified: { $ne: true }, verifiedEmail: null };
const registrationDestination = (user, channel) => channel === "email" ? user.email : normalizePhone(user.phone);
const registrationLabel = channel => channel === "email" ? "email address" : "phone";

export const registerUser = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    const { name, email: rawEmail, phone, password } = req.body;

    if ([name, password, phone].some(value => typeof value !== "string" || !value.trim()) || password.length > 128) {
        return next(new ErrorResponse("Name, phone number, and a valid password are required.", 400));
    }
    const email = emailAddress(typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : rawEmail);
    if (email.endsWith("@user.medicare.com")) {
        return next(new ErrorResponse("Enter your own email address.", 400));
    }
    const { configuration } = await readEmailSettings();
    const step = notificationRule(configuration, "REGISTRATION_OTP").steps[0];

    const isEmailExists = await UserModel.findOne({ email });
    if (isEmailExists) return next(new ErrorResponse("Email already exists", 400));

    const isPhoneExists = await UserModel.findOne({ phone });
    if (isPhoneExists) return next(new ErrorResponse("Phone number already exists", 400));

    const otp = generateOTP();
    let user;

    try {
        user = await UserModel.create({
            name,
            email,
            password,
            phone,
            isPhoneVerified: false,
            phoneVerificationOtp: hashOTP(otp),
            phoneVerificationDestination: registrationDestination({ email, phone }, step.channel),
            registrationDelivery: step,
            phoneVerificationLastSentAt: new Date(),
            phoneVerificationExpires: new Date(Date.now() + 10 * 60 * 1000) // 10 mins
        });
    } catch (error) {
        safeError("CREATE USER ERROR:", error);
        return next(error);
    }

    const outcome = await deliverNotification("REGISTRATION_OTP", step, { phone, email }, { otp }, configuration);
    const sent = outcome.status === "accepted";

    return res.status(201).json({
        success: true,
        smsSent: sent && step.channel === "sms",
        sent,
        channel: step.channel,
        verificationRequired: true,
        message: sent ? `Verification code sent to your ${registrationLabel(step.channel)}.`
            : outcome.status === "unknown" ? "Delivery could not be confirmed. Check for the code before requesting another."
                : "Account created. The verification code could not be sent. Please request another code.",
        userId: user._id,
    });
});

export const resendOTP = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();
    const { userId } = req.body;
    if (typeof userId !== "string" || !/^[a-f0-9]{24}$/i.test(userId)) return next(new ErrorResponse("Invalid user ID", 400));
    const user = await UserModel.findOneAndUpdate({ _id: userId, ...pendingRegistration,
        $or: [{ phoneVerificationLastSentAt: { $exists: false } }, { phoneVerificationLastSentAt: { $lte: new Date(Date.now() - 60000) } }] },
        { $set: { phoneVerificationLastSentAt: new Date() } }, { returnDocument: "after" })
        .select("+phoneVerificationOtp +registrationDelivery");
    if (!user) {
        res.set("Retry-After", "60");
        return next(new ErrorResponse("Wait one minute before requesting another code, or check whether this account is already verified.", 429));
    }
    const otp = generateOTP();
    const step = user.registrationDelivery ?? notificationRule({}, "REGISTRATION_OTP").steps[0];
    const outcome = await deliverNotification("REGISTRATION_OTP", step, user, { otp });
    const sent = outcome.status === "accepted";
    if (!sent && outcome.status !== "unknown") return res.status(503).json({ success: false, smsSent: false, channel: step.channel,
        message: "The code could not be sent. Your previous code remains valid until its expiry." });
    const updated = await UserModel.updateOne({ _id: userId, phone: user.phone, email: user.email, ...pendingRegistration, phoneVerificationOtp: user.phoneVerificationOtp },
        { $set: { phoneVerificationOtp: hashOTP(otp), phoneVerificationDestination: registrationDestination(user, step.channel), phoneVerificationExpires: new Date(Date.now() + 600000), phoneVerificationAttempts: 0 } });
    if (!updated.modifiedCount) return next(new ErrorResponse("Verification state changed. Please log in or request a new code.", 409));
    return res.json({ success: true, sent, smsSent: sent && step.channel === "sms", channel: step.channel,
        message: sent ? `A new code was sent to your ${registrationLabel(step.channel)}.`
            : "Delivery could not be confirmed. Check for the newest code before requesting another." });
});

export const verifyPhone = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();
    const { userId, otp } = req.body;
    if (typeof userId !== "string" || !/^[a-f0-9]{24}$/i.test(userId) || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
        return next(new ErrorResponse("A valid user ID and six-digit OTP are required", 400));
    }
    const user = await UserModel.findOneAndUpdate({ _id: userId, ...pendingRegistration,
        phoneVerificationExpires: { $gt: new Date() },
        $or: [{ phoneVerificationAttempts: { $lt: 5 } }, { phoneVerificationAttempts: { $exists: false } }] },
        { $inc: { phoneVerificationAttempts: 1 } }, { returnDocument: "after" })
        .select("+phoneVerificationOtp +phoneVerificationExpires +phoneVerificationDestination +registrationDelivery");
    if (!user) return next(new ErrorResponse("Code expired, already used, or attempt limit reached. Request a new code.", 400));
    if (!matchesOTP(otp, user.phoneVerificationOtp)) return next(new ErrorResponse("Invalid OTP", 400));
    const channel = user.registrationDelivery?.channel ?? "sms";
    const destination = registrationDestination(user, channel);
    if ((user.phoneVerificationDestination && user.phoneVerificationDestination !== destination) ||
        (channel === "email" && !user.phoneVerificationDestination)) {
        return next(new ErrorResponse("Verification contact changed. Request a new code.", 400));
    }
    const verification = channel === "email" ? { verifiedEmail: destination } : { isPhoneVerified: true };
    if (channel === "sms" && destination && user.phoneVerificationDestination === destination) verification.verifiedRecoveryPhone = destination;
    const verified = await UserModel.findOneAndUpdate({ _id: userId, phone: user.phone, email: user.email, ...pendingRegistration,
        phoneVerificationOtp: user.phoneVerificationOtp, phoneVerificationExpires: { $gt: new Date() } },
        { $set: verification, $unset: { phoneVerificationOtp: 1, phoneVerificationExpires: 1, phoneVerificationAttempts: 1, phoneVerificationDestination: 1, registrationDelivery: 1 } },
        { returnDocument: "after" });
    if (!verified) return next(new ErrorResponse("Code already used or replaced", 409));
    startSession(res, verified);
    return res.json({ success: true, message: "Account verified and logged in successfully", user: verified });
});

export const loginUser = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    const { email, phone, password } = req.body;

    if ((email !== undefined && typeof email !== "string") || (phone !== undefined && typeof phone !== "string") || (!email && !phone) || typeof password !== "string" || !password || password.length > 128) {
        return next(new ErrorResponse("Email/Phone and password are required", 400));
    }

    const query = email ? { email: email.trim().toLowerCase() } : { phone: phone.trim() };
    const user = await UserModel.findOne(query).select("+password +verifiedEmail +registrationDelivery");

    if (!user) {
        return next(new ErrorResponse("Invalid credentials", 400));
    }

    const isPasswordMatched = await user.comparePassword(password);
    if (!isPasswordMatched) {
        return next(new ErrorResponse("Invalid credentials", 400));
    }

    if (staffRoles.includes(user.role) && !email) {
        return next(new ErrorResponse("Use your staff email address to log in.", 403));
    }

    if (user.role === "user" && !user.isPhoneVerified && !(email && user.verifiedEmail === user.email)) {
        if (user.verifiedEmail === user.email) {
            return next(new ErrorResponse("Use your verified email address to log in.", 403));
        }
        return res.status(403).json({
            success: false,
            message: "Please verify your account first",
            userId: user._id,
            channel: user.registrationDelivery?.channel ?? "sms",
        });
    }

    startSession(res, user);

    return res.status(200).json({
        success: true,
        message: "User logged in successfully",
        user: user,
    });
});

export const logoutUser = asyncHandler(async (req, res, next) => {
    await getLocalUserModel().updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
    disconnectUserSockets(req.user._id);
    clearSessionCookies(res);

    return res.status(200).json({
        success: true,
        message: "User logged out successfully",
    });
});

export const getUser = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    const user = await UserModel.findById(req.params.id);

    if (!user) {
        return next(new ErrorResponse("User not found", 404));
    }

    if (String(req.user._id) === String(user._id)) {
        const address = user.addresses?.[0];
        try {
            const pin = await recoverDeliveryCoordinates(getLocalOrderModel(), user._id, address);
            if (pin) address.set(pin);
        } catch (error) {
            safeError("Could not recover saved delivery location:", error);
        }
    }

    return res.status(200).json({
        success: true,
        message: "User fetched successfully",
        user: user,
    });
});

export const updateUser = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    const userId = req.params.id;
    let updateData = req.body;

    if (req.body.data) {
        try {
            updateData = JSON.parse(req.body.data);
        } catch (error) {
            return next(new ErrorResponse("Invalid data format", 400));
        }
    }

    const { name, phone, address, addresses } = updateData;

    const user = await UserModel.findById(userId);

    if (!user) {
        return next(new ErrorResponse("User not found", 404));
    }

    user.name = name || user.name;
    user.phone = phone || user.phone;
    if (address) {
        user.addresses = [
            {
                street: address,
            },
        ];
    }

    if (addresses !== undefined) {
        try { user.addresses = profileAddresses(addresses); }
        catch (error) { return next(new ErrorResponse(error.message, 400)); }
    }

    if (req.image?.fileId) {
        if (user.avatarFileId) {
            try {
                await deleteImageKitFile(user.avatarFileId);
            } catch (err) {
                safeError("Failed to delete old avatar from ImageKit:", err);
            }
        }
        user.avatar = req.image.url;
        user.avatarFileId = req.image.fileId;
    }

    const updatedUser = await user.save({ validateModifiedOnly: true });

    return res.status(200).json({
        success: true,
        message: "User updated successfully",
        user: updatedUser,
    });
});

export const getAllUsers = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel)
        return next(new ErrorResponse("User model not initiated.", 404));

    const view = readView(req.query, ["summary", "picker"]);
    if (view) {
        const page = readPage(req.query);
        const search = req.query.search;
        if (search !== undefined && (typeof search !== "string" || search.length > 120 || /\p{Cc}/u.test(search))) {
            return next(new ErrorResponse("Invalid customer search", 400));
        }
        const term = search?.trim();
        const escaped = term?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const filter = escaped ? { $or: ["name", "email"].map(field => ({ [field]: { $regex: escaped, $options: "i" } })) } : {};
        const fields = view === "picker" ? "name email" : "name email phone role";
        const [users, total] = await Promise.all([
            UserModel.find(filter).select(fields).sort({ name: 1, _id: 1 })
                .skip(page.skip).limit(page.limit).lean(),
            UserModel.countDocuments(filter),
        ]);
        res.set("Cache-Control", "private, no-store");
        return res.json({ success: true, users, pagination: pagination(page, total) });
    }
    const users = await UserModel.find({}).select("-password");

    return res
        .status(200)
        .json({ success: true, message: "Users fetched", users });
});

export const getAccessToken = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    res.set("Cache-Control", "private, no-store");
    const decoded = readSessionCookie(req.cookies?.refreshToken, "refresh");
    if (!decoded) return next(sessionExpired());
    const user = await UserModel.findById(decoded.id);
    if (!user || decoded.version !== (user.sessionVersion || 0) || !accessSessionCookie(res, user, decoded.exp)) {
        return next(sessionExpired());
    }

    return res.status(200).json({
        success: true,
        message: "Access token generated successfully",
    });
});

export const getWishlist = asyncHandler(async (req, res, next) => {
    const WishlistModel = getLocalWishlistModel();

    if (!WishlistModel)
        return next(new ErrorResponse("Wishlist model not initiated.", 404));

    if (readView(req.query, ["summary"])) {
        const saved = await WishlistModel.findOne({ userId: req.user._id }).select("items.product").lean();
        const ids = [...new Set((saved?.items || []).map(item => String(item.product || ""))
            .filter(id => /^[a-f0-9]{24}$/i.test(id)))];
        const found = new Map();
        for (let i = 0; i < ids.length; i += 100) {
            const chunk = ids.slice(i, i + 100);
            const { products } = await searchCatalog({ view: "cards", limit: String(chunk.length) }, { productIds: chunk });
            products.forEach(product => found.set(String(product._id), product));
        }
        res.set("Cache-Control", "private, no-store");
        return res.json({ success: true, wishlist: ids.flatMap(id => found.has(id) ? [found.get(id)] : []) });
    }

    const wishlistDoc = await WishlistModel.findOne({
        userId: req.user._id,
    }).populate({ path: "items.product", model: "Product" });

    if (!wishlistDoc) {
        return res.status(200).json({
            success: true,
            message: "Wishlist fetched successfully",
            wishlist: [],
        });
    }

    const products = wishlistDoc.items.map((i) => i.product).filter(Boolean);

    return res.status(200).json({
        success: true,
        message: "Wishlist fetched successfully",
        wishlist: products,
    });
});

export const addToWishlist = asyncHandler(async (req, res, next) => {
    const WishlistModel = getLocalWishlistModel();
    const ProductModel = getLocalProductModel();
    const UserModel = getLocalUserModel();

    if (!WishlistModel)
        return next(new ErrorResponse("Wishlist model not initiated.", 404));

    const { productId } = req.body;

    if (!productId)
        return next(new ErrorResponse("Product id is required", 400));

    const product = await ProductModel.findById(productId);
    if (!product) return next(new ErrorResponse("Product not found", 404));

    await WishlistModel.init();
    try {
        await WishlistModel.updateOne({ userId: req.user._id }, { $setOnInsert: { userId: req.user._id, items: [] } }, { upsert: true });
    } catch (error) { if (error.code !== 11000) throw error; }
    await WishlistModel.updateOne({ userId: req.user._id, "items.product": { $ne: product._id } }, { $push: { items: { product: product._id } } });
    const wishlistDoc = await WishlistModel.findOne({ userId: req.user._id });
    await UserModel.updateOne({ _id: req.user._id }, { $set: { wishlist: wishlistDoc._id } });

    await wishlistDoc.populate({ path: "items.product", model: "Product" });

    const products = wishlistDoc.items.map((i) => i.product).filter(Boolean);

    return res.status(200).json({
        success: true,
        message: "Product added to wishlist",
        wishlist: products,
    });
});

export const removeFromWishlist = asyncHandler(async (req, res, next) => {
    const WishlistModel = getLocalWishlistModel();

    if (!WishlistModel)
        return next(new ErrorResponse("Wishlist model not initiated.", 404));

    const { productId } = req.params;

    if (!/^[a-f0-9]{24}$/i.test(productId)) return next(new ErrorResponse("Invalid product ID", 400));
    const wishlistDoc = await WishlistModel.findOneAndUpdate({ userId: req.user._id },
        { $pull: { items: { product: productId } } }, { returnDocument: "after" });
    if (!wishlistDoc) return res.json({ success: true, wishlist: [] });

    await wishlistDoc.populate({ path: "items.product", model: "Product" });

    const products = wishlistDoc.items.map((i) => i.product).filter(Boolean);

    return res.status(200).json({
        success: true,
        message: "Product removed from wishlist",
        wishlist: products,
    });
});

export const addUserFromAdmin = asyncHandler(async (req, res, next) => {
    const UserModel = getLocalUserModel();

    if (!UserModel) {
        return next(new ErrorResponse("User model not initiated.", 404));
    }

    const { name, email, password, role = "user", phone } = req.body;
    if (!accountRoles.includes(role)) throw new ErrorResponse("Invalid account role.", 400);
    if (staffRoles.includes(role) && (typeof password !== "string" || password.trim().length < 12 || Buffer.byteLength(password) > 72)) {
        throw new ErrorResponse("Use a staff password of at least 12 characters and at most 72 bytes.", 400);
    }

    if (!name || !email || !password) {
        return next(
            new ErrorResponse("Name, email, and password are required", 400),
        );
    }

    const isEmailExists = await UserModel.findOne({ email });

    if (isEmailExists) {
        return next(
            new ErrorResponse("Email already exists in the system", 400),
        );
    }

    const user = await UserModel.create({
        name,
        email,
        password,
        role,
        phone: phone || "0000000000",
        isVerified: true,
    });

    res.status(201).json({
        success: true,
        message: "User created successfully by admin",
        user: {
            id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            phone: user.phone,
        },
    });
});

export const changeAccountRole = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { role, expectedRole } = req.body || {};
    const editableRoles = ["user", ...staffRoles];
    if (!/^[a-f0-9]{24}$/i.test(id) || !editableRoles.includes(role) || !editableRoles.includes(expectedRole)) {
        throw new ErrorResponse("Select a valid customer or staff role.", 400);
    }
    const User = getLocalUserModel();
    await prepareBusinessRecords();
    const key = `user:${id}:role:${randomUUID()}`;
    const changedId = await User.db.transaction(async session => {
        const target = await User.findById(id).select("+verifiedEmail").session(session);
        if (!target) throw new ErrorResponse("Account not found.", 404);
        if (target.role === "admin" || String(req.user._id) === id) {
            throw new ErrorResponse("Administrator accounts are protected from role changes.", 403);
        }
        if (target.role === role) return null;
        if (target.role !== expectedRole) throw new ErrorResponse("This role changed. Refresh the users list and try again.", 409);
        if (target.role === "user" && !target.isPhoneVerified && !(target.email && target.verifiedEmail === target.email)) {
            throw new ErrorResponse("Verify this customer account before assigning staff access.", 409);
        }
        await User.updateOne({ _id: id }, { $set: { role }, $inc: { sessionVersion: 1 } }, { session, runValidators: true });
        await recordEvent(session, { key, aggregate: "user", recordId: target._id, actor: req.user._id,
            action: "role_changed", details: { from: target.role, to: role } });
        return String(target._id);
    });
    if (changedId) disconnectUserSockets(changedId);
    res.json({ success: true, role });
});
