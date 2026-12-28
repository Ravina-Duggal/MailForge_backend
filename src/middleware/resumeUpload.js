import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const resumesDirectory = path.resolve(currentDirectory, "../../uploads/resumes");

const storage = multer.diskStorage({
  destination(req, file, callback) {
    callback(null, resumesDirectory);
  },
  filename(req, file, callback) {
    const sanitizedBaseName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "-");
    callback(null, `${Date.now()}-${sanitizedBaseName}`);
  }
});

export const resumeUpload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB
  },
  fileFilter(req, file, callback) {
    const allowedExtensions = /pdf|docx|doc|txt/i;
    const extension = path.extname(file.originalname).toLowerCase().substring(1);
    const mimeType = file.mimetype;
    const isExtensionAllowed = allowedExtensions.test(extension);
    const isMimeAllowed = allowedExtensions.test(mimeType) || 
                          mimeType === "application/pdf" || 
                          mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || 
                          mimeType === "application/msword" || 
                          mimeType === "text/plain";

    if (isExtensionAllowed && isMimeAllowed) {
      callback(null, true);
    } else {
      callback(new Error("Only PDF, DOC, DOCX, and TXT files are allowed."));
    }
  }
});
