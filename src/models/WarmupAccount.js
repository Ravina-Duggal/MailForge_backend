import mongoose from "mongoose";

/**
 * WarmupAccount tracks the warmup state of each sender inbox.
 * The warmup process gradually increases send volume while
 * simulating engagement to build domain/IP reputation.
 */
const warmupAccountSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    smtpProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SmtpProfile",
      required: true
    },
    status: {
      type: String,
      enum: ["active", "paused", "completed", "failed"],
      default: "active"
    },
    // Warmup configuration
    config: {
      // Target daily volume after warmup completes
      targetDailyVolume: {
        type: Number,
        default: 100
      },
      // Starting daily volume (day 1)
      startVolume: {
        type: Number,
        default: 5
      },
      // Rate multiplier per day (1.3 = 30% increase daily)
      rampMultiplier: {
        type: Number,
        default: 1.3
      },
      // Total warmup duration in days
      durationDays: {
        type: Number,
        default: 14
      },
      // Reply rate target (% of sent emails that get simulated replies)
      replyRate: {
        type: Number,
        default: 30
      }
    },
    // Current warmup state
    state: {
      currentDay: {
        type: Number,
        default: 1
      },
      currentDailyLimit: {
        type: Number,
        default: 5
      },
      sentToday: {
        type: Number,
        default: 0
      },
      repliesReceivedToday: {
        type: Number,
        default: 0
      },
      totalSent: {
        type: Number,
        default: 0
      },
      totalReplies: {
        type: Number,
        default: 0
      },
      totalOpens: {
        type: Number,
        default: 0
      },
      lastSentAt: Date,
      lastReplyAt: Date,
      dayStartedAt: {
        type: Date,
        default: Date.now
      }
    },
    // Schedule - when to send warmup emails
    schedule: {
      // Hours in UTC when warmup emails can be sent
      activeHoursStart: { type: Number, default: 8 },
      activeHoursEnd: { type: Number, default: 18 },
      // Days of week (0=Sun, 6=Sat)
      activeDays: {
        type: [Number],
        default: [1, 2, 3, 4, 5]
      },
      timezone: {
        type: String,
        default: "UTC"
      }
    },
    startedAt: {
      type: Date,
      default: Date.now
    },
    completedAt: Date,
    pausedAt: Date,
    failureReason: String
  },
  {
    timestamps: true
  }
);

warmupAccountSchema.index({ user: 1, smtpProfile: 1 }, { unique: true });

export const WarmupAccount = mongoose.model("WarmupAccount", warmupAccountSchema);
