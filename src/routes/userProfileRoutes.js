import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { resumeUpload } from "../middleware/resumeUpload.js";
import {
  getUserProfile,
  updateUserProfile,
  parseResumeForProfile
} from "../controllers/userProfileController.js";

const router = Router();

router.use(requireAuth);

router.get("/", getUserProfile);
router.patch("/", updateUserProfile);
router.put("/", updateUserProfile);
router.post("/", updateUserProfile);
router.post("/parse-resume", resumeUpload.single("file"), parseResumeForProfile);

export const userProfileRoutes = router;
