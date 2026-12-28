import { Router } from "express";
import fs from "fs";
import path from "path";

import {
  deleteResume,
  listResumes,
  uploadResume
} from "../controllers/resumeController.js";
import { Resume } from "../models/Resume.js";
import { requireAuth } from "../middleware/auth.js";
import { resumeUpload } from "../middleware/resumeUpload.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

router.use(requireAuth);
router.get("/", listResumes);
router.post("/", resumeUpload.array("files", 10), uploadResume);
router.get("/:id/download", asyncHandler(async (req, res) => {
  const file = await Resume.findOne({ _id: req.params.id, user: req.user._id });
  if (!file) return res.status(404).json({ message: "File not found." });

  const filePath = file.storagePath;
  if (!fs.existsSync(filePath)) return res.status(404).json({ message: "File not found on disk." });

  res.setHeader("Content-Type", file.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `inline; filename="${file.fileName}"`);
  fs.createReadStream(filePath).pipe(res);
}));
router.delete("/:id", deleteResume);

export const resumeRoutes = router;

