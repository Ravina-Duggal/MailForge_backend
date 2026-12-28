import { SmtpProfile } from "../models/SmtpProfile.js";
import { Campaign } from "../models/Campaign.js";
import { calculateProgress } from "../utils/campaignHelpers.js";

let monitorInterval = null;

/**
 * Reputation Monitor
 * 
 * Runs every 60 seconds and:
 * 1. Checks all active sender accounts for reputation damage
 * 2. Auto-pauses senders that exceed bounce/complaint thresholds
 * 3. Auto-pauses campaigns that are using damaged senders
 * 4. Recovers senders that have been paused long enough
 */

const THRESHOLDS = {
  // If bounce rate exceeds this in last 24h, pause sender
  dailyBounceRate: 0.05, // 5%
  // If complaint rate exceeds this in last 24h, pause sender
  dailyComplaintRate: 0.002, // 0.2%
  // Minimum sends before thresholds apply (avoid false positives)
  minimumSendsForThreshold: 10,
  // Hours to keep a sender paused before auto-recovery attempt
  recoveryHours: 24
};

async function runMonitorCycle() {
  try {
    // 1. Check all active sender profiles
    const profiles = await SmtpProfile.find({
      "health.status": { $in: ["healthy", "warning"] },
      "health.sentToday": { $gte: THRESHOLDS.minimumSendsForThreshold }
    });

    for (const profile of profiles) {
      const sentToday = profile.health.sentToday || 1;
      const dailyBounceRate = (profile.health.bouncedToday || 0) / sentToday;
      const dailyComplaintRate = (profile.health.complaintsToday || 0) / sentToday;

      let shouldPause = false;
      let reason = "";

      if (dailyBounceRate > THRESHOLDS.dailyBounceRate) {
        shouldPause = true;
        reason = `Bounce rate ${(dailyBounceRate * 100).toFixed(1)}% exceeded ${THRESHOLDS.dailyBounceRate * 100}% threshold`;
      }

      if (dailyComplaintRate > THRESHOLDS.dailyComplaintRate) {
        shouldPause = true;
        reason = `Complaint rate ${(dailyComplaintRate * 100).toFixed(3)}% exceeded ${THRESHOLDS.dailyComplaintRate * 100}% threshold`;
      }

      if (shouldPause) {
        profile.health.status = "paused";
        profile.health.pausedAt = new Date();
        profile.health.pauseReason = `[Auto] ${reason}`;
        await profile.save();

        console.warn(`[ReputationMonitor] Auto-paused ${profile.fromEmail}: ${reason}`);

        // Auto-pause campaigns using this profile in single-sender mode
        await pauseCampaignsUsingSender(profile._id);
      }
    }

    // 2. Recovery check — resume senders that have been paused for >24h and have recovered
    const pausedProfiles = await SmtpProfile.find({
      "health.status": "paused",
      "health.pausedAt": { $lte: new Date(Date.now() - THRESHOLDS.recoveryHours * 60 * 60 * 1000) }
    });

    for (const profile of pausedProfiles) {
      // Only auto-recover if score is acceptable
      if (profile.health.score >= 60) {
        profile.health.status = "warning"; // Not fully healthy yet
        profile.health.pauseReason = undefined;
        // Reset daily counters for a fresh start
        profile.health.sentToday = 0;
        profile.health.bouncedToday = 0;
        profile.health.complaintsToday = 0;
        profile.health.dailyResetAt = new Date();
        await profile.save();

        console.log(`[ReputationMonitor] Auto-recovered ${profile.fromEmail} (score: ${profile.health.score})`);
      }
    }
  } catch (err) {
    console.error("[ReputationMonitor] Error:", err.message);
  }
}

/**
 * Pause all running campaigns that use a specific SMTP profile as their sole sender
 */
async function pauseCampaignsUsingSender(profileId) {
  const campaigns = await Campaign.find({
    smtpProfile: profileId,
    senderMode: "smtpProfile",
    status: "running"
  });

  for (const campaign of campaigns) {
    campaign.status = "paused";
    campaign.pausedAt = new Date();
    campaign.progress = calculateProgress(campaign.recipients);
    await campaign.save();
    console.warn(`[ReputationMonitor] Auto-paused campaign "${campaign.name}" (sender reputation issue)`);
  }
}

/**
 * Start the reputation monitor (runs every 60s)
 */
export function startReputationMonitor() {
  if (monitorInterval) return;

  monitorInterval = setInterval(runMonitorCycle, 60 * 1000); // Every minute
  console.log("[ReputationMonitor] Started (60s interval)");

  // Run once immediately
  runMonitorCycle();
}

/**
 * Stop the reputation monitor
 */
export function stopReputationMonitor() {
  if (monitorInterval) {
    clearInterval(monitorInterval);
    monitorInterval = null;
  }
}
