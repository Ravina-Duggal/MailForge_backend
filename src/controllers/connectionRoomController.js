import crypto from "crypto";
import { ConnectionRoom } from "../models/ConnectionRoom.js";
import { asyncHandler } from "../utils/asyncHandler.js";

function generateConnectionCode() {
  return Math.floor(100000 + Math.random() * 900000).toString(); // 6 digit code
}

function generateInviteLink() {
  return crypto.randomUUID();
}

export const createRoom = asyncHandler(async (req, res) => {
  const { maxParticipants, isStorageEnabled } = req.body;

  const connectionCode = generateConnectionCode();
  const inviteLink = generateInviteLink();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  const room = await ConnectionRoom.create({
    connectionCode,
    inviteLink,
    creator: req.user._id,
    participants: [req.user._id], // Creator joins automatically
    maxParticipants: maxParticipants || 2,
    isStorageEnabled: isStorageEnabled || false,
    expiresAt,
    status: "active"
  });

  res.status(201).json({ item: room });
});

export const joinRoom = asyncHandler(async (req, res) => {
  const { codeOrLink } = req.body;

  const room = await ConnectionRoom.findOne({
    $or: [{ connectionCode: codeOrLink }, { inviteLink: codeOrLink }],
    status: "active"
  });

  if (!room) {
    return res.status(404).json({ message: "Connection not found or expired." });
  }

  if (new Date() > room.expiresAt) {
    room.status = "expired";
    await room.save();
    return res.status(400).json({ message: "This connection has expired." });
  }

  const isParticipant = room.participants.some(p => p.toString() === req.user._id.toString());

  if (!isParticipant) {
    if (room.participants.length >= room.maxParticipants) {
      return res.status(403).json({ message: "This connection room is full." });
    }
    
    room.participants.push(req.user._id);
    await room.save();
  }

  res.json({ item: room });
});

export const getRoom = asyncHandler(async (req, res) => {
  const room = await ConnectionRoom.findOne({ 
    connectionCode: req.params.code,
    participants: req.user._id
  });

  if (!room) {
    return res.status(404).json({ message: "Room not found or unauthorized." });
  }

  res.json({ item: room });
});

export const leaveRoom = asyncHandler(async (req, res) => {
  const room = await ConnectionRoom.findOne({ connectionCode: req.params.code });
  
  if (room) {
    room.participants = room.participants.filter(p => p.toString() !== req.user._id.toString());
    await room.save();
  }
  
  res.json({ ok: true });
});
