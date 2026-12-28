import { setTimeout as sleep } from "timers/promises";

import { Campaign } from "../models/Campaign.js";
import { ProviderConnection } from "../models/ProviderConnection.js";
import { Resume } from "../models/Resume.js";
import { SmtpProfile } from "../models/SmtpProfile.js";
import { User } from "../models/User.js";
import { resolveSenderProfile, sendCampaignEmail } from "./emailService.js";
import { calculateProgress, findDuplicateEmails } from "../utils/campaignHelpers.js";

const activeCampaigns = new Map();
let scheduleTimer = null;

function refreshProgress(campaign) {
  campaign.progress = calculateProgress(campaign.recipients);
}

async function loadCampaignWithDependencies(campaignId) {
  return Campaign.findById(campaignId)
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("resume")
    .populate("attachments")
    .populate("user");
}

async function finishCampaign(campaign, status) {
  refreshProgress(campaign);
  campaign.status = status;
  campaign.completedAt = status === "completed" ? new Date() : campaign.completedAt;
  await campaign.save();
}

async function markQueuedRecipientsAsCancelled(campaign) {
  campaign.recipients.forEach((recipient) => {
    if (recipient.status === "pending") {
      recipient.status = "cancelled";
      recipient.error = "Campaign stopped before this email was sent.";
    }
  });

  campaign.stoppedAt = new Date();
  refreshProgress(campaign);
  campaign.status = "stopped";
  await campaign.save();
}

async function processCampaign(campaignId, state) {
  try {
    let campaign = await loadCampaignWithDependencies(campaignId);

    if (!campaign) {
      return;
    }

    campaign.duplicateEmails = findDuplicateEmails(campaign.recipients).map((item) => item.email);
    campaign.status = "running";
    campaign.startedAt = campaign.startedAt || new Date();
    refreshProgress(campaign);
    await campaign.save();

    const senderProfile = resolveSenderProfile({
      smtpProfile: campaign.smtpProfile,
      oneTimeSender: campaign.oneTimeSender,
      providerConnection: campaign.providerConnection,
      verifiedSender: campaign.verifiedSender,
      useDefaultSmtp: campaign.senderMode === "defaultSmtp",
      user: campaign.user
    });

    while (true) {
      campaign = await loadCampaignWithDependencies(campaignId);

      if (!campaign) {
        return;
      }

      if (state.stopped) {
        await markQueuedRecipientsAsCancelled(campaign);
        return;
      }

      if (state.paused) {
        campaign.status = "paused";
        campaign.pausedAt = new Date();
        refreshProgress(campaign);
        await campaign.save();
        return;
      }

      let needsSave = false;
      const pendingRecipients = campaign.recipients.filter((recipient) => {
        if (recipient.status !== "pending") return false;
        
        if (recipient.currentStep > 1 && recipient.openedAt) {
          recipient.status = "cancelled";
          recipient.error = "Follow-up skipped (opened).";
          needsSave = true;
          return false;
        }

        if (recipient.nextRunAt && new Date(recipient.nextRunAt) > new Date()) {
          return false;
        }
        return true;
      });

      if (needsSave) {
        await campaign.save();
      }

      if (pendingRecipients.length === 0) {
        await finishCampaign(campaign, "completed");
        return;
      }

      const batchSize = Math.max(1, Number(campaign.rateLimit?.batchSize || 20));
      const pauseBetweenBatchesMs = Math.max(
        0,
        Number(campaign.rateLimit?.pauseBetweenBatchesMs || 15000)
      );
      const batch = pendingRecipients.slice(0, batchSize);

      for (const recipient of batch) {
        if (state.stopped || state.paused) {
          break;
        }

        const now = Date.now();

        if (!state.windowStartedAt || now - state.windowStartedAt >= 60 * 60 * 1000) {
          state.windowStartedAt = now;
          state.sentInWindow = 0;
        }

        let hourlyLimit = Math.max(1, Number(campaign.rateLimit?.hourlyLimit || 80));

        if (campaign.warmup?.enabled) {
          const now = new Date();
          const lastUpdate = new Date(campaign.warmup.lastRateUpdate || campaign.createdAt);
          const hoursSinceUpdate = (now - lastUpdate) / (1000 * 60 * 60);

          if (hoursSinceUpdate >= 24) {
            campaign.warmup.currentRate = Math.min(hourlyLimit, Math.ceil(campaign.warmup.currentRate * 1.2));
            campaign.warmup.lastRateUpdate = now;
            await campaign.save();
          }
          
          hourlyLimit = campaign.warmup.currentRate;
        }

        if (state.sentInWindow >= hourlyLimit) {
          const waitTime = 60 * 60 * 1000 - (now - state.windowStartedAt);
          await sleep(waitTime);
          state.windowStartedAt = Date.now();
          state.sentInWindow = 0;
        }

        const campaignRecipient = campaign.recipients.id(recipient._id);

        campaignRecipient.lastTriedAt = new Date();

        try {
          const currentStep = campaignRecipient.currentStep || 1;
          const currentTemplate = currentStep === 1 
            ? { subjectTemplate: campaign.subjectTemplate, bodyTemplate: campaign.bodyTemplate }
            : campaign.sequences.find(s => s.step === currentStep);

          const preview = await sendCampaignEmail({
            senderProfile,
            campaign: {
              ...campaign.toObject(),
              subjectTemplate: currentTemplate.subjectTemplate,
              bodyTemplate: currentTemplate.bodyTemplate
            },
            recipient: campaignRecipient,
            resume: campaign.resume
          });

          campaignRecipient.status = "sent";
          campaignRecipient.error = "";
          campaignRecipient.sentAt = new Date();
          campaignRecipient.personalizedSubject = preview.subject;
          campaignRecipient.personalizedBody = preview.body;
          state.sentInWindow += 1;

          // Check if there is a next step in the sequence
          const nextStep = campaign.sequences.find(s => s.step === currentStep + 1);
          if (nextStep) {
             // Logic for follow-up: will be handled by the bootstrap/interval logic 
             // to re-queue after delayHours if not opened
             campaignRecipient.status = "pending"; 
             campaignRecipient.currentStep = currentStep + 1;
             // We'll use a new field 'nextRunAt' for simplicity
             campaignRecipient.nextRunAt = new Date(Date.now() + nextStep.delayHours * 60 * 60 * 1000);
          }
        } catch (error) {
          campaignRecipient.status = "failed";
          campaignRecipient.error = error.message;
        }

        refreshProgress(campaign);
        await campaign.save();
      }

      if (!state.stopped && !state.paused) {
        await sleep(pauseBetweenBatchesMs);
      }
    }
  } finally {
    activeCampaigns.delete(campaignId);
  }
}

export function enqueueCampaign(campaignId) {
  if (!campaignId || activeCampaigns.has(String(campaignId))) {
    return;
  }

  const state = {
    paused: false,
    stopped: false,
    sentInWindow: 0,
    windowStartedAt: Date.now()
  };

  activeCampaigns.set(String(campaignId), state);
  processCampaign(String(campaignId), state).catch((error) => {
    console.error("Campaign queue error:", error);
  });
}

export function pauseCampaign(campaignId) {
  const state = activeCampaigns.get(String(campaignId));

  if (state) {
    state.paused = true;
  }
}

export function stopCampaign(campaignId) {
  const state = activeCampaigns.get(String(campaignId));

  if (state) {
    state.stopped = true;
  }
}

export async function retryFailedCampaign(campaignId) {
  const campaign = await Campaign.findById(campaignId);

  if (!campaign) {
    throw new Error("Campaign was not found.");
  }

  campaign.recipients.forEach((recipient) => {
    if (recipient.status === "failed") {
      recipient.status = "pending";
      recipient.error = "";
      recipient.sentAt = undefined;
      recipient.lastTriedAt = undefined;
    }
  });

  refreshProgress(campaign);
  campaign.status = "queued";
  campaign.completedAt = undefined;
  campaign.pausedAt = undefined;
  campaign.stoppedAt = undefined;
  await campaign.save();
  enqueueCampaign(campaignId);

  return campaign;
}

export async function bootstrapCampaignQueue() {
  const dueCampaigns = await Campaign.find({
    status: { $in: ["queued", "scheduled", "running"] },
    $or: [{ scheduledFor: { $exists: false } }, { scheduledFor: null }, { scheduledFor: { $lte: new Date() } }]
  }).select("_id");

  dueCampaigns.forEach((campaign) => enqueueCampaign(campaign._id));

  if (!scheduleTimer) {
    scheduleTimer = setInterval(async () => {
      const scheduledCampaigns = await Campaign.find({
        status: "scheduled",
        scheduledFor: { $lte: new Date() }
      }).select("_id");

      scheduledCampaigns.forEach((campaign) => enqueueCampaign(campaign._id));
    }, 15000);
  }
}

