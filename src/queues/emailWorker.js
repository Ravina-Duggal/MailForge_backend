import { Worker } from "bullmq";
import { getRedisConnection } from "../config/redis.js";
import { Campaign } from "../models/Campaign.js";
import { Suppression } from "../models/Suppression.js";
import { User } from "../models/User.js";
import { resolveSenderProfile, sendCampaignEmail } from "../services/emailService.js";
import { selectBestSender, recordSend, recordBounce } from "../services/inboxRotationService.js";
import { assignVariant, getVariantTemplate, recordVariantSend, checkAndPickWinner } from "../services/abTestService.js";
import { checkISPThrottle, recordISPSend } from "../services/ispThrottleService.js";
import { calculateProgress } from "../utils/campaignHelpers.js";

const QUEUE_NAME = "email-sending";

let worker = null;

async function processEmailJob(job) {
  const { campaignId, recipientId } = job.data;

  const campaign = await Campaign.findById(campaignId)
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("senderEmail")
    .populate("resume")
    .populate("attachments")
    .populate("senderAccounts")
    .populate("user");

  if (!campaign) {
    throw new Error(`Campaign ${campaignId} not found`);
  }

  // If campaign is stopped or paused, skip this job
  if (["stopped", "paused"].includes(campaign.status)) {
    return { skipped: true, reason: `Campaign is ${campaign.status}` };
  }

  const recipient = campaign.recipients.id(recipientId);
  if (!recipient) {
    throw new Error(`Recipient ${recipientId} not found in campaign ${campaignId}`);
  }

  // Skip if no longer pending
  if (recipient.status !== "pending") {
    return { skipped: true, reason: `Recipient status is ${recipient.status}` };
  }

  // Check suppression list
  const suppressed = await Suppression.findOne({
    user: campaign.user._id,
    email: recipient.email.toLowerCase()
  });

  if (suppressed) {
    recipient.status = "cancelled";
    recipient.error = `Suppressed: ${suppressed.reason}`;
    campaign.progress = calculateProgress(campaign.recipients);
    await campaign.save();
    return { skipped: true, reason: "Email is suppressed" };
  }

  // Resolve sender — use rotation if available, otherwise single sender
  let senderProfile;
  let usedProfileId = null;

  if (campaign.senderMode === "rotation" && campaign.senderAccounts?.length > 0) {
    // Inbox rotation mode — pick the best sender
    const profileIds = campaign.senderAccounts.map((a) => a._id || a);
    const selected = await selectBestSender(profileIds, campaign.user._id);

    if (!selected) {
      // All senders exhausted or paused — pause the campaign
      campaign.status = "paused";
      campaign.pausedAt = new Date();
      campaign.progress = calculateProgress(campaign.recipients);
      await campaign.save();
      return { skipped: true, reason: "All sender accounts exhausted or paused" };
    }

    senderProfile = selected;
    usedProfileId = selected.profileId;
  } else {
    // Single sender mode
    senderProfile = resolveSenderProfile({
      smtpProfile: campaign.smtpProfile,
      oneTimeSender: campaign.oneTimeSender,
      providerConnection: campaign.providerConnection,
      verifiedSender: campaign.verifiedSender,
      senderEmail: campaign.senderEmail
    });
    usedProfileId = campaign.smtpProfile?._id || null;
  }

  recipient.lastTriedAt = new Date();

  // Per-ISP throttle check
  const throttleResult = await checkISPThrottle(String(campaign.user._id), recipient.email);
  if (!throttleResult.canSend) {
    // Re-queue with delay rather than failing
    if (throttleResult.delayMs > 0) {
      return { requeue: true, delayMs: throttleResult.delayMs, reason: throttleResult.reason };
    }
    // Daily limit hit — skip this recipient for now
    return { skipped: true, reason: throttleResult.reason };
  }

  try {
    const currentStep = recipient.currentStep || 1;

    // Conditional logic for follow-up steps
    if (currentStep > 1) {
      const sequenceDef = campaign.sequences.find((s) => s.step === currentStep);
      if (sequenceDef?.conditions?.sendIf && sequenceDef.conditions.sendIf !== "always") {
        const condition = sequenceDef.conditions.sendIf;
        let shouldSkip = false;

        switch (condition) {
          case "not_opened":
            if (recipient.openedAt) shouldSkip = true;
            break;
          case "not_clicked":
            if (recipient.clickedAt) shouldSkip = true;
            break;
          case "not_replied":
            if (recipient.repliedAt) shouldSkip = true;
            break;
          case "opened":
            if (!recipient.openedAt) shouldSkip = true;
            break;
          case "clicked":
            if (!recipient.clickedAt) shouldSkip = true;
            break;
        }

        if (shouldSkip) {
          recipient.status = "cancelled";
          recipient.error = `Follow-up skipped: condition "${condition}" not met.`;
          campaign.progress = calculateProgress(campaign.recipients);
          await campaign.save();
          return { skipped: true, reason: `Condition not met: ${condition}` };
        }
      }
    }

    // Determine template — A/B test or regular
    let templateToUse;

    if (currentStep === 1 && campaign.abTest?.enabled) {
      // A/B Testing: assign variant if not already assigned
      let variantName = recipient.abVariant;

      if (!variantName) {
        // Check if winner already picked — use winner for remaining recipients
        if (campaign.abTest.winnerVariant) {
          variantName = campaign.abTest.winnerVariant;
        } else {
          variantName = assignVariant(campaign.abTest.variants);
        }
        recipient.abVariant = variantName;
      }

      templateToUse = getVariantTemplate(campaign, variantName);
    } else if (currentStep === 1) {
      templateToUse = { subjectTemplate: campaign.subjectTemplate, bodyTemplate: campaign.bodyTemplate };
    } else {
      templateToUse = campaign.sequences.find((s) => s.step === currentStep);
    }

    if (!templateToUse) {
      throw new Error(`No template found for step ${currentStep}`);
    }

    const preview = await sendCampaignEmail({
      senderProfile,
      campaign: {
        ...campaign.toObject(),
        subjectTemplate: templateToUse.subjectTemplate,
        bodyTemplate: templateToUse.bodyTemplate
      },
      recipient,
      resume: campaign.resume,
      senderEmail: campaign.senderEmail
    });

    recipient.status = "sent";
    recipient.error = "";
    recipient.sentAt = new Date();
    recipient.sentVia = usedProfileId;
    recipient.personalizedSubject = preview.subject;
    recipient.personalizedBody = preview.body;

    // Increment user's email sent counter
    await User.findByIdAndUpdate(campaign.user._id, { $inc: { emailsSent: 1 } });

    // Record successful send for health tracking
    if (usedProfileId) {
      await recordSend(usedProfileId);
    }

    // Record ISP send
    await recordISPSend(String(campaign.user._id), recipient.email);

    // Record A/B variant send
    if (recipient.abVariant && campaign.abTest?.enabled) {
      await recordVariantSend(campaign._id, recipient.abVariant);
      // Check if we should pick a winner
      await checkAndPickWinner(campaign._id);
    }

    // Check if there is a next step in the sequence
    const nextStep = campaign.sequences.find((s) => s.step === currentStep + 1);
    if (nextStep) {
      recipient.status = "pending";
      recipient.currentStep = currentStep + 1;
      recipient.nextRunAt = new Date(Date.now() + nextStep.delayHours * 60 * 60 * 1000);
    }
  } catch (error) {
    recipient.status = "failed";
    recipient.error = error.message;

    // Auto-suppress on hard bounce indicators
    const hardBouncePatterns = [
      "550", "551", "552", "553", "554",
      "user unknown", "mailbox not found", "no such user",
      "does not exist", "invalid recipient"
    ];
    const errorLower = error.message.toLowerCase();
    const isHardBounce = hardBouncePatterns.some((p) => errorLower.includes(p));

    if (isHardBounce) {
      recipient.bouncedAt = new Date();

      // Record bounce for sender health
      if (usedProfileId) {
        await recordBounce(usedProfileId);
      }

      await Suppression.findOneAndUpdate(
        { user: campaign.user._id, email: recipient.email.toLowerCase() },
        {
          user: campaign.user._id,
          email: recipient.email.toLowerCase(),
          reason: "hard_bounce",
          source: "auto",
          metadata: { campaignId, error: error.message }
        },
        { upsert: true, new: true }
      );
    }
  }

  campaign.progress = calculateProgress(campaign.recipients);

  // Check if campaign is complete
  const stillPending = campaign.recipients.filter(
    (r) => r.status === "pending" && (!r.nextRunAt || new Date(r.nextRunAt) <= new Date())
  );

  if (stillPending.length === 0) {
    const anyPendingWithFutureRun = campaign.recipients.some(
      (r) => r.status === "pending" && r.nextRunAt && new Date(r.nextRunAt) > new Date()
    );
    if (!anyPendingWithFutureRun) {
      campaign.status = "completed";
      campaign.completedAt = new Date();
    }
  }

  await campaign.save();

  // Emit real-time progress to user via socket
  try {
    const { getIO } = await import("../socket.js");
    const io = getIO();
    io.to(`user:${String(campaign.user._id || campaign.user)}`).emit("campaign_progress", {
      campaignId: String(campaign._id),
      progress: campaign.progress,
      status: campaign.status,
      recipient: {
        id: String(recipient._id),
        email: recipient.email,
        status: recipient.status,
        error: recipient.error || ""
      }
    });
  } catch (_) { /* socket not available */ }

  return {
    success: recipient.status === "sent",
    recipientEmail: recipient.email,
    campaignId,
    sentVia: usedProfileId
  };
}

export function startEmailWorker(concurrency = 5) {
  if (worker) return worker;

  worker = new Worker(QUEUE_NAME, processEmailJob, {
    connection: getRedisConnection(),
    concurrency,
    limiter: {
      max: 50,
      duration: 60000 // Max 50 jobs per minute globally
    }
  });

  worker.on("completed", (job, result) => {
    if (result && !result.skipped) {
      // Could emit socket event here for real-time updates
    }
  });

  worker.on("failed", (job, err) => {
    console.error(`[EmailWorker] Job ${job?.id} failed:`, err.message);
  });

  let lastWorkerErrorLog = 0;
  worker.on("error", (err) => {
    const now = Date.now();
    if (now - lastWorkerErrorLog > 30000) {
      console.warn("[EmailWorker] Worker connection warning (retrying):", err.message);
      lastWorkerErrorLog = now;
    }
  });

  console.log(`[EmailWorker] Started with concurrency=${concurrency}`);
  return worker;
}

export function getEmailWorker() {
  return worker;
}

export async function stopEmailWorker() {
  if (worker) {
    await worker.close();
    worker = null;
  }
}
