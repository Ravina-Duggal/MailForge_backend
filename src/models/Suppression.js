import mongoose from "mongoose";

const suppressionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },
    reason: {
      type: String,
      enum: ["hard_bounce", "complaint", "unsubscribe", "manual", "invalid"],
      required: true
    },
    source: {
      type: String,
      enum: ["auto", "webhook", "manual", "import"],
      default: "auto"
    },
    metadata: {
      type: Object,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

// One entry per email per user
suppressionSchema.index({ user: 1, email: 1 }, { unique: true });

export const Suppression = mongoose.model("Suppression", suppressionSchema);
