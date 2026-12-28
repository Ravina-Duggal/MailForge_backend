import mongoose from "mongoose";

const campaignRecipientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },
    title: {
      type: String,
      trim: true
    },
    company: {
      type: String,
      trim: true
    },
    status: {
      type: String,
      enum: ["pending", "sent", "failed", "cancelled"],
      default: "pending"
    },
    currentStep: {
      type: Number,
      default: 1
    },
    error: {
      type: String,
      default: ""
    },
    personalizedSubject: {
      type: String,
      default: ""
    },
    personalizedBody: {
      type: String,
      default: ""
    },
    sentAt: {
      type: Date
    },
    sentVia: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SmtpProfile"
    },
    openedAt: {
      type: Date
    },
    clickedAt: {
      type: Date
    },
    clickCount: {
      type: Number,
      default: 0
    },
    repliedAt: {
      type: Date
    },
    bouncedAt: {
      type: Date
    },
    unsubscribedAt: {
      type: Date
    },
    lastTriedAt: {
      type: Date
    },
    nextRunAt: {
      type: Date
    },
    // A/B test variant assigned to this recipient
    abVariant: {
      type: String
    }
  },
  {
    timestamps: true
  }
);

const campaignSchema = new mongoose.Schema(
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
    subjectTemplate: {
      type: String,
      required: true
    },
    bodyTemplate: {
      type: String,
      required: true
    },
    sequences: [{
      subjectTemplate: String,
      bodyTemplate: String,
      delayHours: Number,
      step: Number,
      // Conditional logic for follow-ups
      conditions: {
        sendIf: {
          type: String,
          enum: ["always", "not_opened", "not_clicked", "not_replied", "opened", "clicked"],
          default: "always"
        }
      }
    }],
    // A/B Testing variants
    abTest: {
      enabled: {
        type: Boolean,
        default: false
      },
      variants: [{
        name: { type: String, default: "A" },
        subjectTemplate: String,
        bodyTemplate: String,
        percentage: { type: Number, default: 50 }, // traffic split %
        // Results
        sent: { type: Number, default: 0 },
        opened: { type: Number, default: 0 },
        clicked: { type: Number, default: 0 },
        replied: { type: Number, default: 0 },
        bounced: { type: Number, default: 0 }
      }],
      // How to pick winner
      winnerCriteria: {
        type: String,
        enum: ["open_rate", "click_rate", "reply_rate"],
        default: "open_rate"
      },
      // How many recipients to test before picking winner
      testSize: {
        type: Number,
        default: 20 // percentage of total recipients
      },
      winnerVariant: {
        type: String // name of the winning variant once determined
      },
      winnerPickedAt: {
        type: Date
      }
    },
    // Smart send-time optimization
    sendTimeOptimization: {
      enabled: {
        type: Boolean,
        default: false
      },
      timezone: {
        type: String,
        default: "UTC"
      },
      // Preferred send window (24h format)
      windowStart: {
        type: Number, // hour 0-23
        default: 9
      },
      windowEnd: {
        type: Number, // hour 0-23
        default: 17
      },
      // Days to send on
      sendDays: {
        type: [Number], // 0=Sun, 1=Mon, ..., 6=Sat
        default: [1, 2, 3, 4, 5] // Mon-Fri
      }
    },
    senderMode: {
      type: String,
      enum: ["smtpProfile", "oneTimeSmtp", "providerConnection", "rotation", "verifiedEmail"],
      required: true
    },
    smtpProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SmtpProfile"
    },
    providerConnection: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ProviderConnection"
    },
    senderEmail: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SenderEmail"
    },
    verifiedSender: {
      fromName: String,
      fromEmail: String
    },
    // Multiple sender accounts for rotation mode
    senderAccounts: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "SmtpProfile"
    }],
    oneTimeSender: {
      fromName: String,
      fromEmail: String,
      host: String,
      port: Number,
      secure: Boolean,
      username: String,
      encryptedPassword: String
    },
    resume: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Resume"
    },
    attachments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Resume"
      }
    ],
    recipients: {
      type: [campaignRecipientSchema],
      default: []
    },
    status: {
      type: String,
      enum: ["draft", "queued", "scheduled", "running", "paused", "stopped", "completed"],
      default: "queued",
      index: true
    },
    rateLimit: {
      batchSize: {
        type: Number,
        default: 20
      },
      pauseBetweenBatchesMs: {
        type: Number,
        default: 15000
      },
      hourlyLimit: {
        type: Number,
        default: 80
      },
      humanLike: {
        type: Boolean,
        default: false
      }
    },
    progress: {
      total: {
        type: Number,
        default: 0
      },
      sent: {
        type: Number,
        default: 0
      },
      failed: {
        type: Number,
        default: 0
      },
      cancelled: {
        type: Number,
        default: 0
      },
      pending: {
        type: Number,
        default: 0
      },
      opened: {
        type: Number,
        default: 0
      },
      clicked: {
        type: Number,
        default: 0
      },
      replied: {
        type: Number,
        default: 0
      },
      bounced: {
        type: Number,
        default: 0
      },
      unsubscribed: {
        type: Number,
        default: 0
      },
      progressPercent: {
        type: Number,
        default: 0
      }
    },
    duplicateEmails: {
      type: [String],
      default: []
    },
    scheduledFor: {
      type: Date
    },
    startedAt: {
      type: Date
    },
    completedAt: {
      type: Date
    },
    pausedAt: {
      type: Date
    },
    stoppedAt: {
      type: Date
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true
    },
    warmup: {
      enabled: {
        type: Boolean,
        default: false
      },
      currentRate: {
        type: Number
      },
      lastRateUpdate: {
        type: Date
      }
    }
  },
  {
    timestamps: true
  }
);

export const Campaign = mongoose.model("Campaign", campaignSchema);

