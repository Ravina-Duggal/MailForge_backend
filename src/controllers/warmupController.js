import { asyncHandler } from "../utils/asyncHandler.js";
import {
  startWarmup,
  pauseWarmup,
  resumeWarmup,
  getWarmupStatus
} from "../services/warmupEngine.js";

// GET /api/warmup - Get warmup status for all accounts
export const listWarmupAccounts = asyncHandler(async (req, res) => {
  const accounts = await getWarmupStatus(req.user._id);
  res.json({ items: accounts });
});

// POST /api/warmup - Start warmup for a profile
export const startWarmupController = asyncHandler(async (req, res) => {
  const { smtpProfileId, ...config } = req.body;

  if (!smtpProfileId) {
    return res.status(400).json({ message: "smtpProfileId is required." });
  }

  const account = await startWarmup(req.user._id, smtpProfileId, config);
  res.status(201).json({ item: account, message: "Warmup started successfully." });
});

// POST /api/warmup/:id/pause - Pause warmup
export const pauseWarmupController = asyncHandler(async (req, res) => {
  const account = await pauseWarmup(req.user._id, req.params.id);
  if (!account) return res.status(404).json({ message: "Warmup account not found." });
  res.json({ item: account, message: "Warmup paused." });
});

// POST /api/warmup/:id/resume - Resume warmup
export const resumeWarmupController = asyncHandler(async (req, res) => {
  const account = await resumeWarmup(req.user._id, req.params.id);
  if (!account) return res.status(404).json({ message: "Warmup account not found or not paused." });
  res.json({ item: account, message: "Warmup resumed." });
});
