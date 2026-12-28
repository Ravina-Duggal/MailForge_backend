import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listSenderEmails,
  addSenderEmail,
  resendVerification,
  verifyEmailToken,
  updateSenderEmail,
  configureSenderSmtp,
  connectGoogle,
  googleSenderCallback,
  deleteSenderEmail
} from "../controllers/senderEmailController.js";

export const senderEmailRoutes = Router();

// Public routes (no auth needed)
senderEmailRoutes.get("/verify/:token", verifyEmailToken);

// Google OAuth callback (no auth — user comes back from Google)
senderEmailRoutes.get("/google/callback", googleSenderCallback);

// Protected routes
senderEmailRoutes.use(requireAuth);
senderEmailRoutes.get("/", listSenderEmails);
senderEmailRoutes.post("/", addSenderEmail);
senderEmailRoutes.post("/:id/resend", resendVerification);
senderEmailRoutes.get("/:id/connect-google", connectGoogle);
senderEmailRoutes.put("/:id/smtp", configureSenderSmtp);
senderEmailRoutes.patch("/:id", updateSenderEmail);
senderEmailRoutes.delete("/:id", deleteSenderEmail);
