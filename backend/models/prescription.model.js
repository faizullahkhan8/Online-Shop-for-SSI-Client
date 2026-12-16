import { Schema } from "mongoose";

const prescriptionSchema = new Schema(
    {
        isArchived: { type: Boolean, default: false },
        history: [{ action: String, from: String, to: String, actor: Schema.Types.ObjectId, reason: String, at: Date }],
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: false,
        },
        name: {
            type: String,
            required: true,
        },
        phone: {
            type: String,
            required() { return !this.checkoutItems?.length; },
        },
        address: {
            text: { type: String, default: "" },
            lat: { type: Number, required() { return !this.checkoutItems?.length; } },
            lng: { type: Number, required() { return !this.checkoutItems?.length; } },
        },
        image: {
            type: String,
            required() { return !this.checkoutItems?.length; },
        },
        imagekitFileId: {
            type: String,
            required() { return !this.checkoutItems?.length; },
        },
        checkoutSignature: { type: String, select: false },
        checkoutActive: { type: Boolean, select: false },
        checkoutItems: [{ _id: false, product: Schema.Types.ObjectId, variantId: Schema.Types.ObjectId, name: String, variantName: String, quantity: Number }],
        approvedAt: Date,
        approvedBy: Schema.Types.ObjectId,
        consumedOrder: Schema.Types.ObjectId,
        privateImage: { type: Buffer, select: false },
        status: {
            type: String,
            enum: ["pending", "processing", "completed", "rejected"],
            default: "pending",
        },
        notes: {
            type: String,
            default: "",
        },
        isViewed: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);

prescriptionSchema.index({ userId: 1, checkoutSignature: 1, status: 1, consumedOrder: 1 });
prescriptionSchema.index({ userId: 1, checkoutSignature: 1, checkoutActive: 1 }, {
    unique: true, partialFilterExpression: { checkoutActive: true },
});

export default prescriptionSchema;
