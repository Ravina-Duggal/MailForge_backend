import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireFeature } from "../middleware/planGate.js";
import {
  generateSubjects,
  generateBody,
  generateReplies,
  personalizeController,
  predictVariants
} from "../controllers/aiController.js";

export const aiRoutes = Router();

aiRoutes.use(requireAuth);

aiRoutes.post("/subjects", requireFeature("aiGenerations"), generateSubjects);
aiRoutes.post("/email-body", requireFeature("aiGenerations"), generateBody);
aiRoutes.post("/reply-suggestions", requireFeature("aiGenerations"), generateReplies);
aiRoutes.post("/personalize", requireFeature("aiGenerations"), personalizeController);
aiRoutes.post("/predict-variants", requireFeature("aiGenerations"), predictVariants);

