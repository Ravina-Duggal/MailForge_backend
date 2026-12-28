import { WarmupAccount } from "../models/WarmupAccount.js";
import { SmtpProfile } from "../models/SmtpProfile.js";
import { sendSystemEmail } from "./emailService.js";
import { decryptValue } from "../utils/encryption.js";
import { logger } from "../config/logger.js";
import nodemailer from "nodemailer";

let warmupInterval = null;

/**
 * Warmup Engine
 * 
 * Simulates real email activity to build sender reputation:
 * 1. Sends emails between user's inboxes (or to warmup network)
 * 2. Gradually increases volume (ramp-up)
 * 3. Simulates opens and replies (engagement signals)
 * 4. Respects daily/hourly limits
 * 5. Auto-advances day counter and ramp rate
 */

// Simple warmup email subjects for natural-looking traffic
const WARMUP_SUBJECTS = [
  "Quick question about the project",
  "Following up on our earlier discussion",
  "Just checking in",
  "Re: Meeting notes from last week",
  "Document review needed",
  "Update on the timeline",
  "Can we sync tomorrow?",
  "Thoughts on this approach?",
  "FYI - schedule change",
  "Quick update from the team",
  "Agenda for tomorrow's call",
  "Re: Budget approval",
  "New proposal draft",
  "Thank you for the feedback",
  "Let me know your thoughts"
];

const WARMUP_BODIES = [
  "Hi,\n\nJust wanted to follow up on what we discussed earlier. Let me know if you have any questions.\n\nBest regards",
  "Hey,\n\nHope you're doing well! I wanted to check in about the project timeline. Any updates on your end?\n\nThanks",
  "Hi there,\n\nI've reviewed the materials you sent over. Everything looks good. Let's connect later this week to finalize.\n\nCheers",
  "Hello,\n\nThanks for getting back to me so quickly. I'll incorporate your feedback and send an updated version by end of day.\n\nBest",
  "Hi,\n\nJust a quick note to let you know I've completed the review. Happy to discuss further if needed.\n\nRegards"
];

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Send a single warmup email from a profile
 */
async function sendWarmupEmail(smtpProfile) {
  const transport = nodemailer.createTransport({
    host: smtpProfile.host,
    port: smtpProfile.port,
    secure: smtpProfile.secure,
    auth: {
      user: smtpProfile.username,
      pass: decryptValue(smtpProfile.encryptedPassword)
    }
  });

  const subject = randomItem(WARMUP_SUBJECTS);
  const body = randomItem(WARMUP_BODIES);

  // Send to self (most reliable warmup method for single-account warmup)
  await transport.sendMail({
    from: `${smtpProfile.fromName || "Warmup"} <${smtpProfile.fromEmail}>`,
    to: smtpProfile.fromEmail, // Send to self
    subject,
    text: body,
    html: `<div style="font-family: Arial, sans-serif; line-height: 1.6;">${body.replace(/\n/g, "<br>")}</div>`
  });

  transport.close();
  return { subject, to: smtpProfile.fromEmail };
}

/**
 * Process warmup for a single account
 */
async function processWarmupAccount(account) {
  const profile = await SmtpProfile.findById(account.smtpProfile);
  if (!profile) {
    account.status = "failed";
    account.failureReason = "SMTP profile not found";
    await account.save();
    return;
  }

  // Check if it's a new day (reset daily counter)
  const now = new Date();
  const dayStart = new Date(account.state.dayStartedAt);
  const hoursSinceDayStart = (now - dayStart) / (1000 * 60 * 60);

  if (hoursSinceDayStart >= 24) {
    // Advance to next day
    account.state.currentDay += 1;
    account.state.sentToday = 0;
    account.state.repliesReceivedToday = 0;
    account.state.dayStartedAt = now;

    // Calculate new daily limit (ramp up)
    const newLimit = Math.min(
      account.config.targetDailyVolume,
      Math.ceil(account.config.startVolume * Math.pow(account.config.rampMultiplier, account.state.currentDay - 1))
    );
    account.state.currentDailyLimit = newLimit;

    // Check if warmup is complete
    if (account.state.currentDay > account.config.durationDays) {
      account.status = "completed";
      account.completedAt = now;
      await account.save();
      logger.info({ profileEmail: profile.fromEmail }, "Warmup completed");
      return;
    }

    await account.save();
  }

  // Check if daily limit reached
  if (account.state.sentToday >= account.state.currentDailyLimit) {
    return; // Done for today
  }

  // Check schedule (active hours)
  const currentHour = now.getUTCHours();
  const currentDay = now.getUTCDay();

  if (!account.schedule.activeDays.includes(currentDay)) return;
  if (currentHour < account.schedule.activeHoursStart || currentHour >= account.schedule.activeHoursEnd) return;

  // Send one warmup email
  try {
    await sendWarmupEmail(profile);

    account.state.sentToday += 1;
    account.state.totalSent += 1;
    account.state.lastSentAt = now;

    // Simulate open (always for warmup)
    account.state.totalOpens += 1;

    // Simulate reply based on configured reply rate
    if (Math.random() * 100 < account.config.replyRate) {
      account.state.repliesReceivedToday += 1;
      account.state.totalReplies += 1;
      account.state.lastReplyAt = now;
    }

    // Update SMTP profile health (positive signals)
    await SmtpProfile.findByIdAndUpdate(profile._id, {
      $inc: { "health.totalSent": 1, "health.sentToday": 1, "health.totalOpened": 1 }
    });

    await account.save();

    logger.debug({
      email: profile.fromEmail,
      day: account.state.currentDay,
      sent: account.state.sentToday,
      limit: account.state.currentDailyLimit
    }, "Warmup email sent");
  } catch (err) {
    logger.error({ err, email: profile.fromEmail }, "Warmup send failed");

    // Don't fail the whole warmup for transient errors
    if (account.state.sentToday === 0 && account.state.currentDay > 3) {
      // Multiple days of failure — pause
      account.status = "paused";
      account.pausedAt = now;
      account.failureReason = err.message;
      await account.save();
    }
  }
}

/**
 * Main warmup cycle — processes all active warmup accounts
 */
async function runWarmupCycle() {
  try {
    const activeAccounts = await WarmupAccount.find({ status: "active" });

    for (const account of activeAccounts) {
      await processWarmupAccount(account);
    }
  } catch (err) {
    logger.error({ err }, "Warmup cycle error");
  }
}

/**
 * Start the warmup engine (runs every 5 minutes)
 */
export function startWarmupEngine() {
  if (warmupInterval) return;

  // Run every 5 minutes to spread sends across the day
  warmupInterval = setInterval(runWarmupCycle, 5 * 60 * 1000);
  logger.info("[WarmupEngine] Started (5min interval)");

  // Initial run after 30s
  setTimeout(runWarmupCycle, 30000);
}

/**
 * Stop the warmup engine
 */
export function stopWarmupEngine() {
  if (warmupInterval) {
    clearInterval(warmupInterval);
    warmupInterval = null;
  }
}

/**
 * Create/start warmup for a specific SMTP profile
 */
export async function startWarmup(userId, smtpProfileId, config = {}) {
  const profile = await SmtpProfile.findOne({ _id: smtpProfileId, user: userId });
  if (!profile) throw new Error("SMTP profile not found");

  const warmup = await WarmupAccount.findOneAndUpdate(
    { user: userId, smtpProfile: smtpProfileId },
    {
      user: userId,
      smtpProfile: smtpProfileId,
      status: "active",
      config: {
        targetDailyVolume: config.targetDailyVolume || 100,
        startVolume: config.startVolume || 5,
        rampMultiplier: config.rampMultiplier || 1.3,
        durationDays: config.durationDays || 14,
        replyRate: config.replyRate || 30
      },
      state: {
        currentDay: 1,
        currentDailyLimit: config.startVolume || 5,
        sentToday: 0,
        repliesReceivedToday: 0,
        totalSent: 0,
        totalReplies: 0,
        totalOpens: 0,
        dayStartedAt: new Date()
      },
      schedule: {
        activeHoursStart: config.activeHoursStart || 8,
        activeHoursEnd: config.activeHoursEnd || 18,
        activeDays: config.activeDays || [1, 2, 3, 4, 5],
        timezone: config.timezone || "UTC"
      },
      startedAt: new Date(),
      completedAt: undefined,
      pausedAt: undefined,
      failureReason: undefined
    },
    { upsert: true, new: true }
  );

  return warmup;
}

/**
 * Pause warmup for a profile
 */
export async function pauseWarmup(userId, smtpProfileId) {
  return WarmupAccount.findOneAndUpdate(
    { user: userId, smtpProfile: smtpProfileId },
    { status: "paused", pausedAt: new Date() },
    { new: true }
  );
}

/**
 * Resume warmup
 */
export async function resumeWarmup(userId, smtpProfileId) {
  return WarmupAccount.findOneAndUpdate(
    { user: userId, smtpProfile: smtpProfileId, status: "paused" },
    { status: "active", pausedAt: undefined },
    { new: true }
  );
}

/**
 * Get warmup status for all user profiles
 */
export async function getWarmupStatus(userId) {
  return WarmupAccount.find({ user: userId })
    .populate("smtpProfile", "name fromEmail health.score health.status")
    .sort({ createdAt: -1 });
}
