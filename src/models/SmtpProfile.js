import mongoose from "mongoose";

const smtpProfileSchema = new mongoose.Schema(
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
    fromName: {
      type: String,
      trim: true
    },
    fromEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },
    host: {
      type: String,
      required: true,
      trim: true
    },
    port: {
      type: Number,
      default: 587
    },
    secure: {
      type: Boolean,
      default: false
    },
    username: {
      type: String,
      required: true,
      trim: true
    },
    encryptedPassword: {
      type: String,
      required: true
    },
    isDefault: {
      type: Boolean,
      default: false
    },
    isVerified: {
      type: Boolean,
      default: false
    },
    lastVerifiedAt: {
      type: Date
    },
    // Per-profile send limits for rotation support
    dailyLimit: {
      type: Number,
      default: 500
    },
    hourlyLimit: {
      type: Number,
      default: 50
    },
    // Health & Reputation tracking
    health: {
      score: {
        type: Number,
        default: 100, // 0-100 scale
        min: 0,
        max: 100
      },
      status: {
        type: String,
        enum: ["healthy", "warning", "critical", "paused"],
        default: "healthy"
      },
      totalSent: {
        type: Number,
        default: 0
      },
      totalBounced: {
        type: Number,
        default: 0
      },
      totalComplaints: {
        type: Number,
        default: 0
      },
      totalOpened: {
        type: Number,
        default: 0
      },
      // Rolling window stats (last 24h)
      sentToday: {
        type: Number,
        default: 0
      },
      sentThisHour: {
        type: Number,
        default: 0
      },
      bouncedToday: {
        type: Number,
        default: 0
      },
      complaintsToday: {
        type: Number,
        default: 0
      },
      lastSentAt: {
        type: Date
      },
      lastBounceAt: {
        type: Date
      },
      lastComplaintAt: {
        type: Date
      },
      pausedAt: {
        type: Date
      },
      pauseReason: {
        type: String
      },
      // Daily reset tracker
      dailyResetAt: {
        type: Date,
        default: Date.now
      },
      hourlyResetAt: {
        type: Date,
        default: Date.now
      }
    }
  },
  {
    timestamps: true
  }
);

export const SmtpProfile = mongoose.model("SmtpProfile", smtpProfileSchema);

