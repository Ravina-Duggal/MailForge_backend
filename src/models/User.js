import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    googleId: {
      type: String,
      sparse: true,
      unique: true
    },
    microsoftId: {
      type: String,
      sparse: true,
      unique: true
    },
    passwordHash: {
      type: String,
      required: function() {
        return !this.googleId && !this.microsoftId;
      }
    },
    resetPasswordToken: String,
    resetPasswordExpires: Date,
    // Active team context
    activeTeam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Team"
    },
    subscription: {
      plan: {
        type: String,
        enum: ["none", "basic", "standard", "pro", "premium", "enterprise"],
        default: "none"
      },
      expiryDate: Date,
      razorpayOrderId: String,
      razorpayPaymentId: String
    },
    emailsSent: {
      type: Number,
      default: 0
    },
    isAdmin: {
      type: Boolean,
      default: false
    },
    isSuspended: {
      type: Boolean,
      default: false
    },
    profile: {
      fullName: { type: String, trim: true, default: "" },
      phone: { type: String, trim: true, default: "" },
      jobTitle: { type: String, trim: true, default: "" },
      portfolioUrl: { type: String, trim: true, default: "" },
      linkedinUrl: { type: String, trim: true, default: "" },
      githubUrl: { type: String, trim: true, default: "" },
      location: { type: String, trim: true, default: "" },
      bio: { type: String, trim: true, default: "" },
      skills: { type: [String], default: [] },
      parsedResumeName: { type: String, default: "" },
      lastParsedAt: { type: Date }
    },
    lastLoginAt: {
      type: Date
    }
  },
  {
    timestamps: true
  }
);

export const User = mongoose.model("User", userSchema);

