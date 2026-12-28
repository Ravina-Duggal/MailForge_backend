import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireFeature } from "../middleware/planGate.js";
import {
  listWarmupAccounts,
  startWarmupController,
  pauseWarmupController,
  resumeWarmupController
} from "../controllers/warmupController.js";

export const warmupRoutes = Router();

warmupRoutes.use(requireAuth);

warmupRoutes.get("/", listWarmupAccounts);
warmupRoutes.post("/", requireFeature("warmupAccounts"), startWarmupController);
warmupRoutes.post("/:id/pause", pauseWarmupController);
warmupRoutes.post("/:id/resume", resumeWarmupController);
