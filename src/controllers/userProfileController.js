import fs from "fs";
import { createRequire } from "module";
import { User } from "../models/User.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { extractProfileFromResumeText } from "../services/aiService.js";

const require = createRequire(import.meta.url);

/**
 * Extract raw text from uploaded file buffer / path.
 */
async function extractRawTextFromFile(filePath, mimeType) {
  try {
    const buffer = fs.readFileSync(filePath);
    
    // Check for PDF
    if (mimeType === "application/pdf" || filePath.toLowerCase().endsWith(".pdf")) {
      try {
        const pdfModule = require("pdf-parse");
        if (typeof pdfModule === "function") {
          const parsed = await pdfModule(buffer);
          if (parsed?.text && parsed.text.trim().length > 10) {
            return parsed.text;
          }
        }
        if (pdfModule.PDFParse) {
          const parser = new pdfModule.PDFParse({ data: buffer });
          const parsed = await parser.getText();
          const text = typeof parsed === "string" ? parsed : parsed?.text;
          if (text && text.trim().length > 10) {
            return text;
          }
        }
      } catch (pdfErr) {
        console.warn("pdf-parse error, trying ASCII fallback:", pdfErr.message);
      }

      // Fallback: extract plain ASCII text from buffer
      const textFromBuffer = buffer.toString("utf-8").replace(/[^\x20-\x7E\n\r\t]/g, " ");
      if (textFromBuffer.trim().length > 30) {
        return textFromBuffer;
      }
    }

    // Default plain text / markdown
    return buffer.toString("utf-8");
  } catch (err) {
    console.error("Text extraction failed:", err);
    return "";
  }
}

/**
 * GET /api/user/profile
 */
export const getUserProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  res.json({
    name: user.name,
    email: user.email,
    profile: user.profile || {}
  });
});

/**
 * PATCH /api/user/profile
 */
export const updateUserProfile = asyncHandler(async (req, res) => {
  const { name, profile } = req.body;
  const user = await User.findById(req.user._id);

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  if (name && typeof name === "string") {
    user.name = name.trim();
  }

  if (profile && typeof profile === "object") {
    user.profile = {
      ...user.profile,
      ...profile,
      skills: Array.isArray(profile.skills) ? profile.skills : (user.profile?.skills || [])
    };
  }

  await user.save();

  res.json({
    message: "Profile updated successfully",
    name: user.name,
    email: user.email,
    profile: user.profile
  });
});

/**
 * POST /api/user/profile/parse-resume
 */
export const parseResumeForProfile = asyncHandler(async (req, res) => {
  const file = req.file || req.files?.[0];

  if (!file) {
    return res.status(400).json({ message: "No resume file uploaded." });
  }

  const rawText = await extractRawTextFromFile(file.path, file.mimetype);

  if (!rawText || rawText.trim().length === 0) {
    return res.status(400).json({ message: "Could not extract text from the uploaded file." });
  }

  const extractedData = await extractProfileFromResumeText(rawText);

  if (!extractedData) {
    return res.status(422).json({ message: "Unable to parse resume details." });
  }

  const user = await User.findById(req.user._id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  if (extractedData.fullName && (!user.name || user.name === "User")) {
    user.name = extractedData.fullName;
  }

  user.profile = {
    ...user.profile,
    ...extractedData,
    parsedResumeName: file.originalname,
    lastParsedAt: new Date()
  };

  await user.save();

  res.json({
    message: "Resume parsed and profile updated successfully!",
    name: user.name,
    email: user.email,
    profile: user.profile,
    extracted: extractedData
  });
});
