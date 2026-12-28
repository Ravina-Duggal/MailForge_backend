import { Router } from "express";

import { requireEmailQuota, requireFeature } from "../middleware/planGate.js";
import { validateRecipients } from "../services/validationService.js";
import {
  archiveCampaignController,
  unarchiveCampaignController,
  createCampaign,
  deleteCampaignController,
  detectDuplicates,
  exportCampaignResults,
  getAbTestResults,
  getCampaign,
  ingestEvent,
  listCampaigns,
  pauseCampaignController,
  previewCampaign,
  resumeCampaignController,
  retryFailedCampaignController,
  stopCampaignController,
  trackClick,
  trackOpen,
  handleUnsubscribe,
  validateContentController
} from "../controllers/campaignController.js";
import { validateContent } from "../services/contentService.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// Public tracking endpoints (no auth needed)
router.get("/:campaignId/track/open/:recipientId", trackOpen);
router.get("/:campaignId/track/click/:recipientId", trackClick);
router.get("/:campaignId/unsubscribe/:recipientId", handleUnsubscribe);

router.use(requireAuth);
router.post("/validate-content", validateContentController);
router.post("/validate-recipients", async (req, res) => {
  const { recipients } = req.body;
  if (!recipients || !Array.isArray(recipients)) {
    return res.status(400).json({ message: "Recipients array required." });
  }
  const result = await validateRecipients(recipients, req.user._id);
  res.json(result);
});
router.post("/preview", previewCampaign);
router.post("/duplicate-check", detectDuplicates);
router.get("/", listCampaigns);
router.post("/", requireEmailQuota, createCampaign);
router.get("/:id", getCampaign);
router.post("/:id/pause", pauseCampaignController);
router.post("/:id/resume", resumeCampaignController);
router.post("/:id/stop", stopCampaignController);
router.post("/:id/retry-failed", retryFailedCampaignController);
router.post("/:id/archive", archiveCampaignController);
router.post("/:id/unarchive", unarchiveCampaignController);
router.delete("/:id", deleteCampaignController);
router.get("/:id/export", requireFeature("exportCsv"), exportCampaignResults);
router.get("/:id/ab-results", requireFeature("abTesting"), getAbTestResults);
router.post("/:id/events", ingestEvent);

export const campaignRoutes = router;

