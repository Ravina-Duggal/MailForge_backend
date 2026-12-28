import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  getDeliverabilityOverview,
  getInboxHealth,
  pauseInbox,
  resumeInbox,
  checkBlacklistStatus,
  getDomainReputation,
  getISPStatsController
} from "../controllers/deliverabilityController.js";

export const deliverabilityRoutes = Router();

deliverabilityRoutes.use(requireAuth);

deliverabilityRoutes.get("/overview", getDeliverabilityOverview);
deliverabilityRoutes.get("/inbox-health", getInboxHealth);
deliverabilityRoutes.get("/isp-stats", getISPStatsController);
deliverabilityRoutes.post("/inbox/:id/pause", pauseInbox);
deliverabilityRoutes.post("/inbox/:id/resume", resumeInbox);
deliverabilityRoutes.post("/blacklist-check", checkBlacklistStatus);
deliverabilityRoutes.get("/domain/:domain/reputation", getDomainReputation);
