import { Schema } from "mongoose";
import { categorySlug, categorySlugWithSuffix } from "../utils/categorySlug.js";

const catgorySchema = new Schema({
    name: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },
    slug: { type: String, unique: true, sparse: true, immutable: true },
    parentId: {
        type: Schema.Types.ObjectId,
        ref: "Category",
        default: null
    },
    image: {
        type: String,
        default: ""
    },
    imagekitFileId: {
        type: String,
        default: ""
    },
    isActive: {
        type: Boolean,
        default: true
    }
}, {
    timestamps: true
})

catgorySchema.pre("validate", async function () {
    if (!this.isNew || !this.name) return;
    const base = categorySlug(this.name, this._id);
    let slug = base;
    for (let attempt = 0; await this.constructor.exists({ slug, _id: { $ne: this._id } }).session(this.$session()); attempt++) {
        slug = categorySlugWithSuffix(base, this._id + (attempt ? "-" + attempt : ""));
    }
    this.slug = slug;
});

export default catgorySchema;
