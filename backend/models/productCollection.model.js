import { Schema } from "mongoose";

const productCollectionSchema = new Schema({
    title: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, immutable: true, unique: true, maxlength: 100 },
    description: { type: String, default: "", maxlength: 600 },
    curator: { type: String, default: "", maxlength: 120 },
    coverImage: { type: String, default: "", maxlength: 1000 },
    visibility: { type: String, enum: ["draft", "link", "discoverable"], default: "draft" },
    productIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
}, { timestamps: true });

productCollectionSchema.index({ visibility: 1, title: 1, _id: 1 });

export default productCollectionSchema;
