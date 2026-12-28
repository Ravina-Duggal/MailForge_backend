import { SmtpProfile } from "../models/SmtpProfile.js";
import { decryptValue } from "../utils/encryption.js";

/**
 * Inbox Rotation Service
 * 
 * Selects the best available sender account based on:
 * - Health score (higher = better)
 * - Current send rates vs limits
 * - Time since last send (spread load)
 * - Status (skip paused/critical accounts)
 */

/**
 * Reset daily/hourly counters if window has passed
 */
function resetCountersIfNeeded(profile) {
  const now = new Date();
  const hourAgo = new Date(now - 60 * 60 * 1000);
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000);

  if (!profile.health.hourlyResetAt || profile.health.hourlyResetAt < hourAgo) {
    profile.health.sentThisHour = 0;
    profile.health.hourlyResetAt = now;
  }

  if (!profile.health.dailyResetAt || profile.health.dailyResetAt < dayAgo) {
    profile.health.sentToday = 0;
    profile.health.bouncedToday = 0;
    profile.health.complaintsToday = 0;
    profile.health.dailyResetAt = now;
  }
}

/**
 * Check if a profile can still send (hasn't hit limits)
 */
function canSend(profile) {
  if (profile.health.status === "paused" || profile.health.status === "critical") {
    return false;
  }

  resetCountersIfNeeded(profile);

  const hourlyLimit = profile.hourlyLimit || 50;
  const dailyLimit = profile.dailyLimit || 500;

  if (profile.health.sentThisHour >= hourlyLimit) return false;
  if (profile.health.sentToday >= dailyLimit) return false;

  return true;
}

/**
 * Calculate a weighted score for sender selection.
 * Higher score = better candidate for next send.
 */
function calculateSelectionScore(profile) {
  let score = profile.health.score || 100;

  // Penalize profiles that sent recently (spread the load)
  if (profile.health.lastSentAt) {
    const secondsSinceLastSend = (Date.now() - new Date(profile.health.lastSentAt).getTime()) / 1000;
    // Bonus for waiting longer (up to +20 points for 60s+ wait)
    score += Math.min(20, secondsSinceLastSend / 3);
  }

  // Penalize profiles near their limit
  const hourlyUsage = profile.health.sentThisHour / (profile.hourlyLimit || 50);
  const dailyUsage = profile.health.sentToday / (profile.dailyLimit || 500);
  score -= hourlyUsage * 15;
  score -= dailyUsage * 10;

  // Warning status gets a penalty
  if (profile.health.status === "warning") {
    score -= 30;
  }

  return score;
}

/**
 * Select the best sender from a list of SMTP profile IDs.
 * Returns the resolved sender profile config ready for nodemailer.
 */
export async function selectBestSender(profileIds, userId) {
  if (!profileIds || profileIds.length === 0) {
    return null;
  }

  const profiles = await SmtpProfile.find({
    _id: { $in: profileIds },
    user: userId
  });

  if (profiles.length === 0) return null;

  // Filter to only sendable profiles
  const available = profiles.filter(canSend);

  if (available.length === 0) {
    // All accounts exhausted or paused
    return null;
  }

  // Sort by selection score (highest first)
  available.sort((a, b) => calculateSelectionScore(b) - calculateSelectionScore(a));

  const selected = available[0];

  return {
    profileId: selected._id,
    label: selected.name,
    fromName: selected.fromName,
    fromEmail: selected.fromEmail,
    host: selected.host,
    port: selected.port,
    secure: selected.secure,
    username: selected.username,
    password: decryptValue(selected.encryptedPassword)
  };
}

/**
 * Record a successful send for a profile
 */
export async function recordSend(profileId) {
  const profile = await SmtpProfile.findById(profileId);
  if (!profile) return;

  resetCountersIfNeeded(profile);

  profile.health.totalSent += 1;
  profile.health.sentToday += 1;
  profile.health.sentThisHour += 1;
  profile.health.lastSentAt = new Date();

  await profile.save();
}

/**
 * Record a bounce event for a profile
 */
export async function recordBounce(profileId) {
  const profile = await SmtpProfile.findById(profileId);
  if (!profile) return;

  resetCountersIfNeeded(profile);

  profile.health.totalBounced += 1;
  profile.health.bouncedToday += 1;
  profile.health.lastBounceAt = new Date();

  // Recalculate health score
  recalculateHealthScore(profile);
  await profile.save();
}

/**
 * Record a spam complaint for a profile
 */
export async function recordComplaint(profileId) {
  const profile = await SmtpProfile.findById(profileId);
  if (!profile) return;

  resetCountersIfNeeded(profile);

  profile.health.totalComplaints += 1;
  profile.health.complaintsToday += 1;
  profile.health.lastComplaintAt = new Date();

  // Complaints are very serious - bigger penalty
  recalculateHealthScore(profile);
  await profile.save();
}

/**
 * Record an open event (positive signal)
 */
export async function recordOpen(profileId) {
  if (!profileId) return;
  await SmtpProfile.findByIdAndUpdate(profileId, {
    $inc: { "health.totalOpened": 1 }
  });
}

/**
 * Recalculate health score and auto-pause if needed
 */
function recalculateHealthScore(profile) {
  const totalSent = profile.health.totalSent || 1;
  const bounceRate = profile.health.totalBounced / totalSent;
  const complaintRate = profile.health.totalComplaints / totalSent;

  // Daily rates for immediate action
  const sentToday = profile.health.sentToday || 1;
  const dailyBounceRate = profile.health.bouncedToday / sentToday;
  const dailyComplaintRate = profile.health.complaintsToday / sentToday;

  // Start at 100, deduct for issues
  let score = 100;

  // Lifetime bounce rate penalty (up to -30)
  score -= Math.min(30, bounceRate * 300);

  // Lifetime complaint rate penalty (up to -40, complaints are worse)
  score -= Math.min(40, complaintRate * 4000);

  // Daily bounce spike penalty (up to -20)
  score -= Math.min(20, dailyBounceRate * 200);

  // Daily complaint spike penalty (up to -30)
  score -= Math.min(30, dailyComplaintRate * 3000);

  // Ensure bounds
  score = Math.max(0, Math.min(100, Math.round(score)));

  profile.health.score = score;

  // Auto-status assignment
  if (score >= 70) {
    profile.health.status = "healthy";
  } else if (score >= 40) {
    profile.health.status = "warning";
  } else {
    // Critical - auto-pause
    profile.health.status = "critical";
    profile.health.pausedAt = new Date();
    profile.health.pauseReason = `Health score dropped to ${score}. Bounce rate: ${(bounceRate * 100).toFixed(1)}%, Complaint rate: ${(complaintRate * 100).toFixed(2)}%`;
  }

  // IMMEDIATE PAUSE TRIGGERS (regardless of overall score)
  if (dailyBounceRate > 0.05) { // >5% bounce today
    profile.health.status = "paused";
    profile.health.pausedAt = new Date();
    profile.health.pauseReason = `Daily bounce rate ${(dailyBounceRate * 100).toFixed(1)}% exceeds 5% threshold`;
  }

  if (dailyComplaintRate > 0.002) { // >0.2% complaints today
    profile.health.status = "paused";
    profile.health.pausedAt = new Date();
    profile.health.pauseReason = `Daily complaint rate ${(dailyComplaintRate * 100).toFixed(2)}% exceeds 0.2% threshold`;
  }
}

/**
 * Manually pause a sender account
 */
export async function pauseSender(profileId, reason) {
  await SmtpProfile.findByIdAndUpdate(profileId, {
    "health.status": "paused",
    "health.pausedAt": new Date(),
    "health.pauseReason": reason || "Manually paused"
  });
}

/**
 * Resume a paused sender account
 */
export async function resumeSender(profileId) {
  const profile = await SmtpProfile.findById(profileId);
  if (!profile) return;

  profile.health.status = profile.health.score >= 70 ? "healthy" : "warning";
  profile.health.pausedAt = undefined;
  profile.health.pauseReason = undefined;
  await profile.save();
}

/**
 * Get health summary for all user's profiles
 */
export async function getInboxHealthSummary(userId) {
  const profiles = await SmtpProfile.find({ user: userId }).select(
    "name fromEmail health dailyLimit hourlyLimit"
  );

  return profiles.map((p) => ({
    id: p._id,
    name: p.name,
    fromEmail: p.fromEmail,
    score: p.health.score,
    status: p.health.status,
    totalSent: p.health.totalSent,
    totalBounced: p.health.totalBounced,
    totalComplaints: p.health.totalComplaints,
    totalOpened: p.health.totalOpened,
    bounceRate: p.health.totalSent > 0
      ? ((p.health.totalBounced / p.health.totalSent) * 100).toFixed(2) + "%"
      : "0%",
    complaintRate: p.health.totalSent > 0
      ? ((p.health.totalComplaints / p.health.totalSent) * 100).toFixed(3) + "%"
      : "0%",
    openRate: p.health.totalSent > 0
      ? ((p.health.totalOpened / p.health.totalSent) * 100).toFixed(1) + "%"
      : "0%",
    sentToday: p.health.sentToday,
    dailyLimit: p.dailyLimit,
    hourlyLimit: p.hourlyLimit,
    lastSentAt: p.health.lastSentAt,
    pauseReason: p.health.pauseReason || null
  }));
}
