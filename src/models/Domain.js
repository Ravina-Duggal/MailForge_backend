import mongoose from "mongoose";

const domainSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    domain: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },
    status: {
      type: String,
      enum: ["pending", "dns_pending", "verified", "failed"],
      default: "pending"
    },
    // DKIM keypair
    dkimSelector: {
      type: String,
      default: "mailer"
    },
    dkimPublicKey: {
      type: String
    },
    dkimPrivateKey: {
      type: String // stored encrypted
    },
    // Verification tokens for DNS TXT records
    domainVerificationToken: {
      type: String
    },
    // DNS check results
    dnsChecks: {
      spf: {
        status: { type: String, enum: ["pass", "fail", "pending"], default: "pending" },
        record: String,
        checkedAt: Date
      },
      dkim: {
        status: { type: String, enum: ["pass", "fail", "pending"], default: "pending" },
        record: String,
        checkedAt: Date
      },
      dmarc: {
        status: { type: String, enum: ["pass", "fail", "pending"], default: "pending" },
        record: String,
        policy: String,
        checkedAt: Date
      },
      domainVerification: {
        status: { type: String, enum: ["pass", "fail", "pending"], default: "pending" },
        checkedAt: Date
      }
    },
    verifiedAt: Date,
    lastCheckedAt: Date
  },
  { timestamps: true }
);

// Unique domain per user
domainSchema.index({ user: 1, domain: 1 }, { unique: true });

export const Domain = mongoose.model("Domain", domainSchema);
