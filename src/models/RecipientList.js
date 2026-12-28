import mongoose from "mongoose";

const recipientSchema = new mongoose.Schema(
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
    }
  },
  {
    _id: false
  }
);

const recipientListSchema = new mongoose.Schema(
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
    recipients: {
      type: [recipientSchema],
      default: []
    },
    isPublic: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

export const RecipientList = mongoose.model("RecipientList", recipientListSchema);

