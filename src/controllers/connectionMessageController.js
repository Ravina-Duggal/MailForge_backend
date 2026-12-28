import fs from "fs";
import path from "path";
import { ConnectionRoom } from "../models/ConnectionRoom.js";
import { ConnectionMessage } from "../models/ConnectionMessage.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const getMessages = asyncHandler(async (req, res) => {
  const room = await ConnectionRoom.findOne({ 
    connectionCode: req.params.code,
    participants: req.user._id
  });

  if (!room || !room.isStorageEnabled) {
    // If storage is disabled, we don't serve history from the DB
    return res.json({ items: [] });
  }

  const messages = await ConnectionMessage.find({ room: room._id })
    .populate("sender", "name email")
    .sort({ createdAt: 1 });

  res.json({ items: messages });
});

export const uploadFile = asyncHandler(async (req, res) => {
  const { code } = req.params;
  
  const room = await ConnectionRoom.findOne({
    connectionCode: code,
    participants: req.user._id,
    status: "active"
  });

  if (!room) {
    // Clean up uploaded file if room is invalid
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(404).json({ message: "Active connection not found." });
  }

  if (!req.file) {
    return res.status(400).json({ message: "No file uploaded." });
  }

  const fileUrl = `/uploads/temp-shares/${req.file.filename}`;
  const fileMetadata = {
    fileName: req.file.originalname,
    fileSize: req.file.size,
    mimeType: req.file.mimetype,
    storagePath: req.file.path
  };

  // If storage is not enabled, set document to expire when the room expires
  const expiresAt = room.isStorageEnabled ? undefined : room.expiresAt;

  const message = await ConnectionMessage.create({
    room: room._id,
    sender: req.user._id,
    type: "file",
    content: fileUrl,
    fileMetadata,
    expiresAt
  });

  await message.populate("sender", "name email");

  res.status(201).json({ item: message });
});

export const downloadFile = asyncHandler(async (req, res) => {
  const { filename } = req.params;
  const filePath = path.resolve("uploads/temp-shares", filename);

  // Safe path check to prevent directory traversal
  const targetDir = path.resolve("uploads/temp-shares");
  if (!filePath.startsWith(targetDir)) {
    return res.status(403).json({ message: "Access denied." });
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ message: "File not found or expired." });
  }

  // Retrieve original filename from metadata and verify room membership to prevent IDOR
  const message = await ConnectionMessage.findOne({ content: `/uploads/temp-shares/${filename}` });
  if (!message) {
    return res.status(404).json({ message: "File not found or expired." });
  }

  const room = await ConnectionRoom.findOne({
    _id: message.room,
    participants: req.user._id
  });

  if (!room) {
    return res.status(403).json({ message: "Access denied. You are not authorized to download this file." });
  }

  const downloadName = message?.fileMetadata?.fileName || filename;
  res.download(filePath, downloadName);
});
