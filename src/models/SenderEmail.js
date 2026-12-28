import mongoose from "mongoose";

const senderEmailSchema = new mongoose.Schema(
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
    fromName: {
      type: String,
      trim: true,
      default: ""
    },
    domain: {
      type: String,
      trim: true,
      lowercase: true
    },
    status: {
      type: String,
      enum: ["pending", "verified", "failed"],
      default: "pending"
    },
    verificationToken: {
      type: String
    },
    verificationTokenExpires: {
      type: Date
    },
    verifiedAt: {
      type: Date
    },
    // SMTP credentials for sending through this email
    smtp: {
      host: { type: String, default: "" },
      port: { type: Number, default: 587 },
      secure: { type: Boolean, default: false },
      username: { type: String, default: "" },
      encryptedPassword: { type: String, default: "" }
    },
    // Whether SMTP/OAuth is configured and ready to send
    smtpConfigured: {
      type: Boolean,
      default: false
    },
    // How this sender sends emails: "smtp" or "gmail_api"
    sendMethod: {
      type: String,
      enum: ["smtp", "gmail_api", ""],
      default: ""
    },
    // OAuth tokens (for Gmail API / Microsoft Graph)
    oauth: {
      provider: { type: String, default: "" },
      accessToken: { type: String, default: "" },
      refreshToken: { type: String, default: "" },
      expiresAt: { type: Date }
    },
    // Optional: link to an SMTP profile if they want to use this email with their own SMTP
    smtpProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SmtpProfile"
    },
    // Link to domain (for DKIM signing)
    domainRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Domain"
    }
  },
  { timestamps: true }
);

// Unique email per user
senderEmailSchema.index({ user: 1, email: 1 }, { unique: true });

export const SenderEmail = mongoose.model("SenderEmail", senderEmailSchema);
