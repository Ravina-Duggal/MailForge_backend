import mongoose from "mongoose";

const teamMemberSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    role: {
      type: String,
      enum: ["owner", "admin", "member", "viewer"],
      default: "member"
    },
    joinedAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: false }
);

const teamInviteSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    role: {
      type: String,
      enum: ["admin", "member", "viewer"],
      default: "member"
    },
    token: {
      type: String,
      required: true
    },
    expiresAt: {
      type: Date,
      required: true
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    }
  },
  { _id: true, timestamps: true }
);

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    members: {
      type: [teamMemberSchema],
      default: []
    },
    invites: {
      type: [teamInviteSchema],
      default: []
    },
    subscription: {
      plan: {
        type: String,
        enum: ["none", "basic", "standard", "premium", "enterprise"],
        default: "none"
      },
      expiryDate: Date,
      maxMembers: {
        type: Number,
        default: 3
      }
    },
    settings: {
      defaultTimezone: {
        type: String,
        default: "UTC"
      },
      defaultSendWindow: {
        start: { type: Number, default: 9 },
        end: { type: Number, default: 17 }
      }
    }
  },
  {
    timestamps: true
  }
);

// Index for fast member lookup
teamSchema.index({ "members.user": 1 });

export const Team = mongoose.model("Team", teamSchema);
