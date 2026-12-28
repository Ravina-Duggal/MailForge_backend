import mongoose from "mongoose";

const ConnectionRoomSchema = new mongoose.Schema(
  {
    connectionCode: { type: String, required: true, unique: true, index: true },
    inviteLink: { type: String, unique: true, sparse: true, index: true },
    creator: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    maxParticipants: { type: Number, default: 2 },
    isStorageEnabled: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ["active", "expired"], default: "active" }
  },
  { timestamps: true }
);

export const ConnectionRoom = mongoose.model("ConnectionRoom", ConnectionRoomSchema);
