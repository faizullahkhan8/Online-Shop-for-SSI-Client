import { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import { accountRoles } from "../utils/staffRoles.js";

const userSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        phone: {
            type: String,
        },
        password: {
            type: String,
            required: true,
            select: false,
        },
        isPhoneVerified: {
            type: Boolean,
            default: false,
        },
        phoneVerificationOtp: {
            type: String,
            select: false,
        },
        phoneVerificationExpires: {
            type: Date,
            select: false,
        },
        phoneVerificationAttempts: { type: Number, default: 0, select: false },
        phoneVerificationLastSentAt: { type: Date, select: false },
        phoneVerificationDestination: { type: String, select: false },
        registrationDelivery: { type: Schema.Types.Mixed, select: false },
        verifiedEmail: { type: String, select: false },
        promotionPreferences: {
            email: { type: Boolean, default: false },
            sms: { type: Boolean, default: false },
        },
        emailVerification: {
            type: new Schema({ email: String, hash: String, sentAt: Date, expiresAt: Date, attempts: Number, sessionVersion: Number }, { _id: false }),
            select: false,
        },
        verifiedRecoveryPhone: { type: String, index: true, sparse: true, select: false },
        passwordRecovery: {
            type: new Schema({
                id: { type: String, index: true, sparse: true },
                channel: String,
                destination: String,
                issuedAt: Date,
                expiresAt: Date,
                attempts: Number,
                sessionVersion: Number,
                otpHash: String,
                grantHash: String,
            }, { _id: false }),
            select: false,
        },
        sessionVersion: { type: Number, default: 0 },
        role: {
            type: String,
            enum: accountRoles,
            default: "user",
        },
        avatar: {
            type: String,
            default: "",
        },
        avatarFileId: {
            type: String,
            default: "",
        },
        addresses: [
            {
                street: { type: String, default: "" },
                addressLine2: { type: String, default: "" },
                city: { type: String, default: "" },
                state: { type: String, default: "" },
                postalCode: { type: String, default: "" },
                country: { type: String, default: "" },
                lat: { type: Number },
                lng: { type: Number },
            },
        ],
        cart: [
            {
                product: { type: Schema.Types.ObjectId, ref: "Product" },
                quantity: { type: Number, default: 1 },
            },
        ],
        // single wishlist document per user
        wishlist: {
            type: Schema.Types.ObjectId,
            ref: "Wishlist",
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// Also protect newly created documents and explicitly selected auth fields.
const hideAuthenticationFields = (_document, value) => {
    delete value.password;
    delete value.phoneVerificationOtp;
    delete value.phoneVerificationExpires;
    delete value.phoneVerificationAttempts;
    delete value.phoneVerificationLastSentAt;
    delete value.phoneVerificationDestination;
    delete value.registrationDelivery;
    delete value.verifiedEmail;
    delete value.emailVerification;
    delete value.verifiedRecoveryPhone;
    delete value.passwordRecovery;
    delete value.sessionVersion;
    return value;
};
userSchema.set("toJSON", { transform: hideAuthenticationFields });
userSchema.set("toObject", { transform: hideAuthenticationFields });

userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;
    if (!this.isNew) this.sessionVersion = (this.sessionVersion || 0) + 1;

    try {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
    } catch (error) {
        throw new Error(error);
    }
});

userSchema.methods.comparePassword = async function (password) {
    return await bcrypt.compare(password, this.password);
};

export default userSchema;
