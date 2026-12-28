import mongoose from "mongoose";

const ConnectionMessageSchema = new mongoose.Schema(
  {
    room: { type: mongoose.Schema.Types.ObjectId, ref: "ConnectionRoom", required: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["text", "file", "system"], required: true },
    content: { type: String },
    fileMetadata: {
      fileName: { type: String },
      fileSize: { type: Number },
      mimeType: { type: String },
      storagePath: { type: String }
    },
    expiresAt: { type: Date }
  },
  { timestamps: true }
);

// TTL index to automatically delete documents when expiresAt is reached
ConnectionMessageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ConnectionMessage = mongoose.model("ConnectionMessage", ConnectionMessageSchema);
