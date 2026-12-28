import mongoose from "mongoose";

const providerConnectionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    provider: {
      type: String,
      enum: ["gmail", "outlook", "custom"],
      required: true
    },
    type: {
      type: String,
      enum: ["oauth", "smtp"],
      default: "oauth"
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },
    metadata: {
      type: Object,
      default: {}
    },
    encryptedSecret: {
      type: String,
      default: ""
    },
    active: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

export const ProviderConnection = mongoose.model("ProviderConnection", providerConnectionSchema);

