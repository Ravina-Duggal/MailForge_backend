import { Router } from "express";

import {
  createSmtpProfile,
  deleteSmtpProfile,
  listSmtpProfiles,
  revealSmtpProfilePassword,
  updateSmtpProfile
} from "../controllers/smtpProfileController.js";
import {
  testSmtpProfile,
  testSmtpCredentials
} from "../controllers/smtpVerificationController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);
router.get("/", listSmtpProfiles);
router.post("/", createSmtpProfile);
router.post("/test-credentials", testSmtpCredentials);
router.get("/:id/reveal-password", revealSmtpProfilePassword);
router.post("/:id/test", testSmtpProfile);
router.put("/:id", updateSmtpProfile);
router.delete("/:id", deleteSmtpProfile);

export const smtpProfileRoutes = router;
