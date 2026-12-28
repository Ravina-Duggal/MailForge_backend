import { Campaign } from "../models/Campaign.js";
import { addEmailJob, removeCampaignJobs } from "../queues/emailQueue.js";
import { calculateSendDelay } from "./sendTimeService.js";
import { calculateProgress, findDuplicateEmails } from "../utils/campaignHelpers.js";

let scheduleTimer = null;

/**
 * Enqueue all pending recipients of a campaign into BullMQ
 */
export async function enqueueCampaign(campaignId) {
  const campaign = await Campaign.findById(campaignId).populate("user");
  if (!campaign) return;

  campaign.duplicateEmails = findDuplicateEmails(campaign.recipients).map((i) => i.email);
  campaign.status = "running";
  campaign.startedAt = campaign.startedAt || new Date();
  campaign.progress = calculateProgress(campaign.recipients);
  await campaign.save();

  const hourlyLimit = campaign.warmup?.enabled
    ? campaign.warmup.currentRate || 10
    : campaign.rateLimit?.hourlyLimit || 80;

  const batchSize = campaign.rateLimit?.batchSize || 20;
  const pauseBetweenBatchesMs = campaign.rateLimit?.pauseBetweenBatchesMs || 15000;

  // Get pending recipients ready to send
  const pending = campaign.recipients.filter((r) => {
    if (r.status !== "pending") return false;
    if (r.nextRunAt && new Date(r.nextRunAt) > new Date()) return false;
    return true;
  });

  // Stagger jobs with delays to respect rate limits + send-time optimization
  let jobIndex = 0;
  for (const recipient of pending) {
    let delayMs;
    
    if (campaign.rateLimit?.humanLike) {
      // Human-like: Stagger emails evenly based on hourly limit with a +/- 30% random jitter
      const avgIntervalMs = 3600000 / hourlyLimit;
      const baseDelayMs = jobIndex * avgIntervalMs;
      const jitterMs = (Math.random() * 0.6 - 0.3) * avgIntervalMs;
      delayMs = Math.max(0, Math.floor(baseDelayMs + jitterMs));
    } else {
      // Batch mode (Robotic)
      const batchNumber = Math.floor(jobIndex / batchSize);
      delayMs = batchNumber * pauseBetweenBatchesMs;
    }

    // Add send-time optimization delay if enabled
    if (campaign.sendTimeOptimization?.enabled) {
      const sendTimeDelay = calculateSendDelay({
        recipientEmail: recipient.email,
        sendTimeConfig: campaign.sendTimeOptimization
      });
      delayMs = Math.max(delayMs, sendTimeDelay);
    }

    await addEmailJob(
      {
        campaignId: String(campaign._id),
        recipientId: String(recipient._id),
        recipientEmail: recipient.email
      },
      {
        delay: delayMs,
        jobId: `${campaign._id}-${recipient._id}-step${recipient.currentStep || 1}-${Date.now()}`
      }
    );

    jobIndex++;
  }
}

/**
 * Pause a campaign - removes pending jobs from queue
 */
export async function pauseCampaign(campaignId) {
  const removed = await removeCampaignJobs(campaignId);

  await Campaign.findByIdAndUpdate(campaignId, {
    status: "paused",
    pausedAt: new Date()
  });

  return removed;
}

/**
 * Stop a campaign - removes pending jobs and marks recipients as cancelled
 */
export async function stopCampaign(campaignId) {
  await removeCampaignJobs(campaignId);

  const campaign = await Campaign.findById(campaignId);
  if (!campaign) return;

  campaign.recipients.forEach((r) => {
    if (r.status === "pending") {
      r.status = "cancelled";
      r.error = "Campaign stopped before this email was sent.";
    }
  });

  campaign.status = "stopped";
  campaign.stoppedAt = new Date();
  campaign.progress = calculateProgress(campaign.recipients);
  await campaign.save();
}

/**
 * Resume a paused campaign
 */
export async function resumeCampaign(campaignId) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) return;

  campaign.status = "queued";
  campaign.pausedAt = undefined;
  await campaign.save();

  await enqueueCampaign(campaignId);
}

/**
 * Retry failed recipients
 */
export async function retryFailedCampaign(campaignId) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) throw new Error("Campaign not found.");

  campaign.recipients.forEach((r) => {
    if (r.status === "failed" || r.status === "cancelled") {
      r.status = "pending";
      r.error = "";
      r.sentAt = undefined;
      r.lastTriedAt = undefined;
    }
  });

  campaign.progress = calculateProgress(campaign.recipients);
  campaign.status = "queued";
  campaign.completedAt = undefined;
  campaign.pausedAt = undefined;
  campaign.stoppedAt = undefined;
  await campaign.save();

  await enqueueCampaign(campaignId);
  return campaign;
}

/**
 * Bootstrap: re-enqueue campaigns that were running/queued when server stopped
 */
export async function bootstrapCampaignQueue() {
  const dueCampaigns = await Campaign.find({
    status: { $in: ["queued", "running"] },
    $or: [
      { scheduledFor: { $exists: false } },
      { scheduledFor: null },
      { scheduledFor: { $lte: new Date() } }
    ]
  }).select("_id");

  for (const campaign of dueCampaigns) {
    await enqueueCampaign(campaign._id);
  }

  // Schedule checker - picks up scheduled campaigns and follow-up sequences
  if (!scheduleTimer) {
    scheduleTimer = setInterval(async () => {
      try {
        // Scheduled campaigns ready to send
        const scheduled = await Campaign.find({
          status: "scheduled",
          scheduledFor: { $lte: new Date() }
        }).select("_id");

        for (const campaign of scheduled) {
          await enqueueCampaign(campaign._id);
        }

        // Running campaigns with follow-up steps ready
        const withFollowups = await Campaign.find({
          status: { $in: ["running", "completed"] },
          "recipients.status": "pending",
          "recipients.nextRunAt": { $lte: new Date() }
        }).select("_id");

        for (const campaign of withFollowups) {
          // Update status back to running if it was completed
          await Campaign.findByIdAndUpdate(campaign._id, { status: "running" });
          await enqueueCampaign(campaign._id);
        }

        // Warmup rate update - increase rate for warmup-enabled campaigns every 24h
        const warmupCampaigns = await Campaign.find({
          status: "running",
          "warmup.enabled": true,
          "warmup.lastRateUpdate": { $lte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
        });

        for (const campaign of warmupCampaigns) {
          const maxRate = campaign.rateLimit?.hourlyLimit || 80;
          campaign.warmup.currentRate = Math.min(
            maxRate,
            Math.ceil(campaign.warmup.currentRate * 1.2)
          );
          campaign.warmup.lastRateUpdate = new Date();
          await campaign.save();
        }
      } catch (err) {
        console.error("[CampaignScheduler] Error:", err.message);
      }
    }, 15000);
  }
}
