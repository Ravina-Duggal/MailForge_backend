import fs from "fs";

import { Resume } from "../models/Resume.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const listResumes = asyncHandler(async (req, res) => {
  const resumes = await Resume.find({ user: req.user._id }).sort({ updatedAt: -1 });
  res.json({ items: resumes });
});

export const uploadResume = asyncHandler(async (req, res) => {
  const files = req.files || [];
  
  if (files.length === 0) {
    return res.status(400).json({ message: "No files were uploaded." });
  }

  const results = await Promise.all(
    files.map((file) => {
      const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "-");
      return Resume.create({
        user: req.user._id,
        name: sanitizedName,
        fileName: sanitizedName,
        storagePath: file.path,
        mimeType: file.mimetype,
        size: file.size
      });
    })
  );

  res.status(201).json({ items: results });
});

export const deleteResume = asyncHandler(async (req, res) => {
  const resume = await Resume.findOneAndDelete({ _id: req.params.id, user: req.user._id });

  if (resume?.storagePath) {
    fs.unlink(resume.storagePath, () => {});
  }

  res.status(204).send();
});

