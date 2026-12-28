import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { requireAuth } from "../middleware/auth.js";
import {
  createRoom,
  joinRoom,
  getRoom,
  leaveRoom
} from "../controllers/connectionRoomController.js";
import {
  getMessages,
  uploadFile,
  downloadFile
} from "../controllers/connectionMessageController.js";

const router = express.Router();

// Ensure upload directory exists
const uploadDir = "uploads/temp-shares";
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + "-" + file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_"));
  }
});

// Configure 50MB file size limit by default for temp shares
const upload = multer({ 
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }
});

// Room routes
router.post("/", requireAuth, createRoom);
router.post("/join", requireAuth, joinRoom);
router.get("/:code", requireAuth, getRoom);
router.post("/:code/leave", requireAuth, leaveRoom);

// Message & File routes
router.get("/:code/messages", requireAuth, getMessages);
router.post("/:code/files", requireAuth, upload.single("file"), uploadFile);
router.get("/download/:filename", requireAuth, downloadFile);

export { router as connectionRoutes };
