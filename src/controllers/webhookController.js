import { Campaign } from "../models/Campaign.js";
import { Suppression } from "../models/Suppression.js";
import { SmtpProfile } from "../models/SmtpProfile.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { calculateProgress } from "../utils/campaignHelpers.js";
import { recordBounce, recordComplaint } from "../services/inboxRotationService.js";

/**
 * Generic webhook handler for bounce/complaint events.
 * Supports multiple formats: SES SNS, Mailgun, SendGrid, custom.
 * 
 * POST /api/webhooks/bounce
 * Body: { email, type, provider?, campaignId?, profileId?, raw? }
 */
export const handleBounceWebhook = asyncHandler(async (req, res) => {
  const events = normalizeWebhookPayload(req.body, req.headers);

  for (const event of events) {
    await processWebhookEvent(event);
  }

  res.json({ ok: true, processed: events.length });
});

/**
 * AWS SES via SNS webhook
 * POST /api/webhooks/ses
 */
export const handleSesWebhook = asyncHandler(async (req, res) => {
  const body = req.body;

  // Handle SNS subscription confirmation
  if (body.Type === "SubscriptionConfirmation") {
    // Auto-confirm by visiting the SubscribeURL
    try {
      const { default: axios } = await import("axios");
      await axios.get(body.SubscribeURL);
    } catch (e) {
      console.warn("[Webhook/SES] Failed to confirm subscription:", e.message);
    }
    return res.json({ ok: true, message: "Subscription confirmed" });
  }

  // Handle notification
  if (body.Type === "Notification") {
    let message;
    try {
      message = JSON.parse(body.Message);
    } catch {
      return res.status(400).json({ message: "Invalid SES message" });
    }

    const events = [];

    if (message.notificationType === "Bounce") {
      for (const recipient of message.bounce?.bouncedRecipients || []) {
        events.push({
          email: recipient.emailAddress?.toLowerCase(),
          type: message.bounce.bounceType === "Permanent" ? "hard_bounce" : "soft_bounce",
          provider: "ses",
          raw: message
        });
      }
    }

    if (message.notificationType === "Complaint") {
      for (const recipient of message.complaint?.complainedRecipients || []) {
        events.push({
          email: recipient.emailAddress?.toLowerCase(),
          type: "complaint",
          provider: "ses",
          raw: message
        });
      }
    }

    for (const event of events) {
      await processWebhookEvent(event);
    }

    return res.json({ ok: true, processed: events.length });
  }

  res.json({ ok: true });
});

/**
 * Mailgun webhook
 * POST /api/webhooks/mailgun
 */
export const handleMailgunWebhook = asyncHandler(async (req, res) => {
  const data = req.body["event-data"] || req.body;
  const events = [];

  const eventType = data.event;
  const email = data.recipient?.toLowerCase();

  if (!email) {
    return res.json({ ok: true });
  }

  if (eventType === "failed" || eventType === "bounced") {
    const severity = data.severity === "permanent" ? "hard_bounce" : "soft_bounce";
    events.push({ email, type: severity, provider: "mailgun", raw: data });
  }

  if (eventType === "complained") {
    events.push({ email, type: "complaint", provider: "mailgun", raw: data });
  }

  if (eventType === "unsubscribed") {
    events.push({ email, type: "unsubscribe", provider: "mailgun", raw: data });
  }

  for (const event of events) {
    await processWebhookEvent(event);
  }

  res.json({ ok: true, processed: events.length });
});

/**
 * SendGrid event webhook
 * POST /api/webhooks/sendgrid
 */
export const handleSendgridWebhook = asyncHandler(async (req, res) => {
  const events = [];

  // SendGrid sends an array of events
  const payload = Array.isArray(req.body) ? req.body : [req.body];

  for (const item of payload) {
    const email = item.email?.toLowerCase();
    if (!email) continue;

    if (item.event === "bounce" || item.event === "dropped") {
      events.push({ email, type: "hard_bounce", provider: "sendgrid", raw: item });
    }
    if (item.event === "spamreport") {
      events.push({ email, type: "complaint", provider: "sendgrid", raw: item });
    }
    if (item.event === "unsubscribe" || item.event === "group_unsubscribe") {
      events.push({ email, type: "unsubscribe", provider: "sendgrid", raw: item });
    }
  }

  for (const event of events) {
    await processWebhookEvent(event);
  }

  res.json({ ok: true, processed: events.length });
});

/**
 * Normalize a generic webhook payload into standard event format
 */
function normalizeWebhookPayload(body, headers) {
  // Already in our format
  if (body.email && body.type) {
    return [{ email: body.email.toLowerCase(), type: body.type, provider: body.provider || "custom", profileId: body.profileId, campaignId: body.campaignId }];
  }

  // Batch format
  if (Array.isArray(body.events)) {
    return body.events.map((e) => ({
      email: e.email?.toLowerCase(),
      type: e.type,
      provider: e.provider || "custom",
      profileId: e.profileId,
      campaignId: e.campaignId
    })).filter((e) => e.email && e.type);
  }

  return [];
}

/**
 * Process a single webhook event:
 * 1. Add to suppression list (for hard bounces and complaints)
 * 2. Update campaign recipient status
 * 3. Update sender profile health
 */
async function processWebhookEvent(event) {
  const { email, type, profileId } = event;
  if (!email) return;

  // 1. Suppression for hard bounces and complaints
  if (type === "hard_bounce" || type === "complaint" || type === "unsubscribe") {
    // Find the user from campaigns that sent to this email
    const campaign = await Campaign.findOne({
      "recipients.email": email,
      "recipients.status": "sent"
    }).sort({ updatedAt: -1 });

    if (campaign) {
      const reason = type === "unsubscribe" ? "unsubscribe" :
                     type === "complaint" ? "complaint" : "hard_bounce";

      await Suppression.findOneAndUpdate(
        { user: campaign.user, email },
        {
          user: campaign.user,
          email,
          reason,
          source: "webhook",
          metadata: { provider: event.provider, receivedAt: new Date() }
        },
        { upsert: true }
      );

      // 2. Update recipient in campaign
      const recipient = campaign.recipients.find((r) => r.email === email);
      if (recipient) {
        if (type === "hard_bounce" || type === "soft_bounce") {
          recipient.bouncedAt = new Date();
        }
        if (type === "unsubscribe") {
          recipient.unsubscribedAt = new Date();
        }
        campaign.progress = calculateProgress(campaign.recipients);
        await campaign.save();
      }

      // 3. Update sender health
      const senderProfileId = profileId || recipient?.sentVia;
      if (senderProfileId) {
        if (type === "hard_bounce" || type === "soft_bounce") {
          await recordBounce(senderProfileId);
        }
        if (type === "complaint") {
          await recordComplaint(senderProfileId);
        }
      }
    }
  }
}
