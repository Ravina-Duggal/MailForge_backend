import { Campaign } from "../models/Campaign.js";
import { ProviderConnection } from "../models/ProviderConnection.js";
import { Resume } from "../models/Resume.js";
import { SenderEmail } from "../models/SenderEmail.js";
import { SmtpProfile } from "../models/SmtpProfile.js";
import { Suppression } from "../models/Suppression.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { buildCampaignResultsCsv } from "../utils/csv.js";
import {
  buildPreviewHtml,
  calculateProgress,
  findDuplicateEmails,
  prepareRecipients
} from "../utils/campaignHelpers.js";
import { encryptValue } from "../utils/encryption.js";
import {
  enqueueCampaign,
  pauseCampaign,
  resumeCampaign,
  retryFailedCampaign,
  stopCampaign
} from "../services/campaignQueueV2.js";
import { validateContent } from "../services/contentService.js";

export const validateContentController = asyncHandler(async (req, res) => {
  const result = await validateContent(req.body.subject, req.body.body);
  res.json(result);
});

async function hydrateCampaignQuery(userId) {
  return Campaign.find({ user: userId })
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("resume")
    .sort({ createdAt: -1 });
}

export const previewCampaign = asyncHandler(async (req, res) => {
  const recipient = req.body.recipient || {};
  const preview = buildPreviewHtml(req.body.subject, req.body.body, recipient, req.user);
  res.json({ preview });
});

export const detectDuplicates = asyncHandler(async (req, res) => {
  const recipients = prepareRecipients(req.body.recipients);
  res.json({
    duplicates: findDuplicateEmails(recipients),
    totalRecipients: recipients.length
  });
});

export const listCampaigns = asyncHandler(async (req, res) => {
  const { search, archived } = req.query;
  const query = { user: req.user._id };

  if (search) {
    query.name = { $regex: search, $options: "i" };
  }

  if (archived === "true") {
    query.isArchived = true;
  } else {
    query.isArchived = { $ne: true };
  }

  const campaigns = await Campaign.find(query)
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("resume")
    .sort({ createdAt: -1 });

  res.json({ items: campaigns });
});

export const archiveCampaignController = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { isArchived: true },
    { new: true }
  );

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  res.json({ item: campaign });
});

export const unarchiveCampaignController = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { isArchived: false },
    { new: true }
  );

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  res.json({ item: campaign });
});

export const deleteCampaignController = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOneAndDelete({ _id: req.params.id, user: req.user._id });

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  // Remove pending jobs from queue
  try {
    const { removeCampaignJobs } = await import("../queues/emailQueue.js");
    await removeCampaignJobs(req.params.id);
  } catch (_) { /* ignore if no jobs */ }

  res.status(204).send();
});

export const getCampaign = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOne({ _id: req.params.id, user: req.user._id })
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("resume");

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  res.json({ item: campaign });
});

export const createCampaign = asyncHandler(async (req, res) => {
  const allRecipients = prepareRecipients(req.body.recipients);

  if (allRecipients.length === 0) {
    return res.status(400).json({ message: "At least one recipient is required." });
  }

  // Remove duplicate emails — keep first occurrence only
  const duplicateEmails = findDuplicateEmails(allRecipients).map((item) => item.email);
  const seen = new Set();
  const recipients = allRecipients.filter((r) => {
    const email = r.email.toLowerCase();
    if (seen.has(email)) return false;
    seen.add(email);
    return true;
  });

  const progress = calculateProgress(
    recipients.map((recipient) => ({
      ...recipient,
      status: "pending"
    }))
  );

  const campaignPayload = {
    user: req.user._id,
    name: req.body.name || `Campaign ${new Date().toLocaleString()}`,
    subjectTemplate: req.body.subjectTemplate,
    bodyTemplate: req.body.bodyTemplate,
    senderMode: req.body.senderMode,
    smtpProfile: req.body.smtpProfileId || undefined,
    providerConnection: req.body.providerConnectionId || undefined,
    senderAccounts: req.body.senderAccountIds || [],
    resume: req.body.resumeId || undefined,
    attachments: req.body.attachmentIds || [],
    recipients: recipients.map((recipient) => ({
      ...recipient,
      status: "pending"
    })),
    rateLimit: {
      batchSize: Number(req.body.rateLimit?.batchSize || 20),
      pauseBetweenBatchesMs: Number(req.body.rateLimit?.pauseBetweenBatchesMs || 15000),
      hourlyLimit: Number(req.body.rateLimit?.hourlyLimit || 80)
    },
    progress,
    duplicateEmails,
    scheduledFor: req.body.scheduledFor || undefined,
    status: req.body.scheduledFor ? "scheduled" : "queued",
    warmup: {
      enabled: Boolean(req.body.warmup?.enabled),
      currentRate: Number(req.body.warmup?.startRate || 10),
      lastRateUpdate: new Date()
    }
  };

  // Add send-time optimization if enabled
  if (req.body.sendTimeOptimization?.enabled) {
    campaignPayload.sendTimeOptimization = {
      enabled: true,
      timezone: req.body.sendTimeOptimization.timezone || "UTC",
      windowStart: Number(req.body.sendTimeOptimization.windowStart ?? 9),
      windowEnd: Number(req.body.sendTimeOptimization.windowEnd ?? 17),
      sendDays: req.body.sendTimeOptimization.sendDays || [1, 2, 3, 4, 5]
    };
  }

  // Add A/B test config if enabled
  if (req.body.abTest?.enabled && req.body.abTest.variants?.length >= 2) {
    campaignPayload.abTest = {
      enabled: true,
      variants: req.body.abTest.variants.map((v) => ({
        name: v.name,
        subjectTemplate: v.subjectTemplate,
        bodyTemplate: v.bodyTemplate,
        percentage: Number(v.percentage || 50),
        sent: 0,
        opened: 0,
        clicked: 0,
        replied: 0,
        bounced: 0
      })),
      winnerCriteria: req.body.abTest.winnerCriteria || "open_rate",
      testSize: Number(req.body.abTest.testSize || 20)
    };
  }

  if (req.body.senderMode === "oneTimeSmtp") {
    campaignPayload.oneTimeSender = {
      fromName: req.body.oneTimeSender?.fromName,
      fromEmail: req.body.oneTimeSender?.fromEmail,
      host: req.body.oneTimeSender?.host,
      port: Number(req.body.oneTimeSender?.port || 587),
      secure: Boolean(req.body.oneTimeSender?.secure),
      username: req.body.oneTimeSender?.username,
      encryptedPassword: encryptValue(req.body.oneTimeSender?.password)
    };
  }

  if (req.body.senderMode === "verifiedEmail") {
    const senderEmail = await SenderEmail.findOne({
      _id: req.body.senderEmailId,
      user: req.user._id,
      status: "verified"
    });

    if (!senderEmail) {
      return res.status(404).json({ message: "Verified sender email not found or not verified." });
    }

    if (!senderEmail.smtpConfigured) {
      return res.status(400).json({ message: "This sender email has no SMTP configured. Please configure SMTP credentials in the Verification tab." });
    }

    campaignPayload.senderEmail = senderEmail._id;

    // Store verified sender info — SMTP credentials are on the SenderEmail doc itself
    campaignPayload.verifiedSender = {
      fromName: senderEmail.fromName || "",
      fromEmail: senderEmail.email
    };
  }

  if (campaignPayload.smtpProfile) {
    const profile = await SmtpProfile.findOne({ _id: campaignPayload.smtpProfile, user: req.user._id });

    if (!profile) {
      return res.status(404).json({ message: "SMTP profile not found." });
    }
  }

  if (campaignPayload.providerConnection) {
    const providerConnection = await ProviderConnection.findOne({
      _id: campaignPayload.providerConnection,
      user: req.user._id
    });

    if (!providerConnection) {
      return res.status(404).json({ message: "Provider connection not found." });
    }
  }

  if (campaignPayload.resume) {
    const resume = await Resume.findOne({ _id: campaignPayload.resume, user: req.user._id });

    if (!resume) {
      return res.status(404).json({ message: "Resume not found." });
    }
  }

  if (campaignPayload.attachments && campaignPayload.attachments.length > 0) {
    const validAttachments = await Resume.find({
      _id: { $in: campaignPayload.attachments },
      user: req.user._id
    });
    if (validAttachments.length !== campaignPayload.attachments.length) {
      return res.status(404).json({ message: "One or more attachments not found in library." });
    }
  }

  const campaign = await Campaign.create(campaignPayload);

  if (campaign.status === "queued") {
    enqueueCampaign(campaign._id);
  }

  const hydratedCampaign = await Campaign.findById(campaign._id)
    .populate("smtpProfile")
    .populate("providerConnection")
    .populate("resume");

  res.status(201).json({ item: hydratedCampaign });
});

export const pauseCampaignController = asyncHandler(async (req, res) => {
  await pauseCampaign(req.params.id);
  res.json({ ok: true });
});

export const resumeCampaignController = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOne({ _id: req.params.id, user: req.user._id });

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  await resumeCampaign(req.params.id);
  const updated = await Campaign.findById(req.params.id);
  res.json({ item: updated });
});

export const stopCampaignController = asyncHandler(async (req, res) => {
  await stopCampaign(req.params.id);
  res.json({ ok: true });
});

export const retryFailedCampaignController = asyncHandler(async (req, res) => {
  const campaign = await retryFailedCampaign(req.params.id);
  res.json({ item: campaign });
});

export const exportCampaignResults = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOne({ _id: req.params.id, user: req.user._id });

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  const { status } = req.query;
  let csv = "";
  let filename = `${campaign.name}-results.csv`;

  if (status === "duplicate") {
    csv = buildDuplicatesCsv(campaign.duplicateEmails || []);
    filename = `${campaign.name}-duplicates.csv`;
  } else {
    csv = buildCampaignResultsCsv(campaign, status || null);
    if (status) {
      filename = `${campaign.name}-${status}.csv`;
    }
  }

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename=\"${filename}\"`);
  res.send(csv);
});

export const trackOpen = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findById(req.params.campaignId);

  if (campaign) {
    const recipient = campaign.recipients.id(req.params.recipientId);

    if (recipient && !recipient.openedAt) {
      recipient.openedAt = new Date();
      campaign.progress = calculateProgress(campaign.recipients);
      await campaign.save();

      // Record A/B variant open
      if (recipient.abVariant && campaign.abTest?.enabled) {
        const { recordVariantOpen } = await import("../services/abTestService.js");
        await recordVariantOpen(campaign._id, recipient.abVariant);
      }

      // Record open for sender health
      if (recipient.sentVia) {
        const { recordOpen } = await import("../services/inboxRotationService.js");
        await recordOpen(recipient.sentVia);
      }
    }
  }

  const pixelBuffer = Buffer.from(
    "R0lGODlhAQABAPAAAAAAAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
    "base64"
  );

  res.setHeader("Content-Type", "image/gif");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.end(pixelBuffer);
});

export const trackClick = asyncHandler(async (req, res) => {
  const { campaignId, recipientId } = req.params;
  const { url } = req.query;

  if (!url) {
    return res.status(400).send("Missing redirect URL");
  }

  const campaign = await Campaign.findById(campaignId);

  if (campaign) {
    const recipient = campaign.recipients.id(recipientId);

    if (recipient) {
      // Record click - increment click count
      if (!recipient.clickedAt) {
        recipient.clickedAt = new Date();
      }
      recipient.clickCount = (recipient.clickCount || 0) + 1;

      // Also mark as opened if not already
      if (!recipient.openedAt) {
        recipient.openedAt = new Date();
      }

      campaign.progress = calculateProgress(campaign.recipients);
      await campaign.save();

      // Record A/B variant click
      if (recipient.abVariant && campaign.abTest?.enabled) {
        const { recordVariantClick } = await import("../services/abTestService.js");
        await recordVariantClick(campaign._id, recipient.abVariant);
      }
    }
  }

  // Redirect to the actual URL
  const decodedUrl = decodeURIComponent(url);
  res.redirect(302, decodedUrl);
});

export const handleUnsubscribe = asyncHandler(async (req, res) => {
  const { campaignId, recipientId } = req.params;

  const campaign = await Campaign.findById(campaignId);

  if (campaign) {
    const recipient = campaign.recipients.id(recipientId);

    if (recipient) {
      recipient.unsubscribedAt = new Date();
      recipient.status = "cancelled";
      recipient.error = "Recipient unsubscribed.";

      // Add to global suppression list
      await Suppression.findOneAndUpdate(
        { user: campaign.user, email: recipient.email.toLowerCase() },
        {
          user: campaign.user,
          email: recipient.email.toLowerCase(),
          reason: "unsubscribe",
          source: "auto",
          metadata: { campaignId: String(campaignId) }
        },
        { upsert: true, new: true }
      );

      campaign.progress = calculateProgress(campaign.recipients);
      await campaign.save();
    }
  }

  // Show a simple confirmation page
  res.send(`
    <!DOCTYPE html>
    <html>
    <head><title>Unsubscribed</title></head>
    <body style="font-family: -apple-system, sans-serif; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; background: #0f1117; color: #e2e8f0;">
      <div style="text-align: center; max-width: 400px; padding: 40px;">
        <h2 style="margin-bottom: 12px;">Successfully Unsubscribed</h2>
        <p style="color: #94a3b8;">You have been removed from this mailing list and will no longer receive emails from this sender.</p>
      </div>
    </body>
    </html>
  `);
});

export const ingestEvent = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOne({ _id: req.params.id, user: req.user._id });

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  const recipient = campaign.recipients.find(
    (item) => item.email === String(req.body.email || "").trim().toLowerCase()
  );

  if (!recipient) {
    return res.status(404).json({ message: "Recipient not found for this campaign." });
  }

  const eventType = req.body.type;

  if (eventType === "reply") {
    recipient.repliedAt = new Date();
  }

  if (eventType === "bounce") {
    recipient.bouncedAt = new Date();
  }

  campaign.progress = calculateProgress(campaign.recipients);
  await campaign.save();

  res.json({ ok: true });
});


export const getAbTestResults = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findOne({ _id: req.params.id, user: req.user._id });

  if (!campaign) {
    return res.status(404).json({ message: "Campaign not found." });
  }

  if (!campaign.abTest?.enabled) {
    return res.json({ enabled: false, message: "A/B testing is not enabled for this campaign." });
  }

  const { getAbTestResults: getResults } = await import("../services/abTestService.js");
  const results = getResults(campaign);
  res.json(results);
});
