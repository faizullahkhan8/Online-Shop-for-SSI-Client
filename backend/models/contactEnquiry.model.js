import { Schema } from "mongoose";

export const contactStatuses = ["new", "in-progress", "resolved"];

const contactEnquirySchema = new Schema({
    _id: { type: String, required: true },
    name: { type: String, required: true, maxlength: 100 },
    email: { type: String, required: true, maxlength: 254 },
    subject: { type: String, required: true, maxlength: 140 },
    message: { type: String, required: true, maxlength: 3000 },
    status: { type: String, enum: contactStatuses, default: "new" },
}, { timestamps: true, versionKey: false });

contactEnquirySchema.index({ createdAt: -1, _id: -1 });
contactEnquirySchema.index({ status: 1, createdAt: -1, _id: -1 });

export default contactEnquirySchema;
