import { asyncHandler } from "../utils/asyncHandler.js";
import { Domain } from "../models/Domain.js";
import { Campaign } from "../models/Campaign.js";
import { SmtpProfile } from "../models/SmtpProfile.js";
import { Suppression } from "../models/Suppression.js";
import { getInboxHealthSummary, pauseSender, resumeSender } from "../services/inboxRotationService.js";
import { checkBlacklists } from "../services/blacklistService.js";
import { getISPStats } from "../services/ispThrottleService.js";
import { getQueueMetrics } from "../queues/emailQueue.js";

/**
 * GET /api/deliverability/overview
 * Full deliverability dashboard data
 */
export const getDeliverabilityOverview = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const [inboxHealth, domains, suppressionStats, queueMetrics] = await Promise.all([
    getInboxHealthSummary(userId),
    Domain.find({ user: userId }).select("domain status dnsChecks verifiedAt"),
    Suppression.aggregate([
      { $match: { user: userId } },
      { $group: { _id: "$reason", count: { $sum: 1 } } }
    ]),
    getQueueMetrics()
  ]);

  // Calculate aggregated campaign metrics for the last 30 days
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const recentCampaigns = await Campaign.find({
    user: userId,
    startedAt: { $gte: thirtyDaysAgo }
  }).select("progress");

  const aggregated = recentCampaigns.reduce(
    (acc, c) => {
      acc.totalSent += c.progress.sent || 0;
      acc.totalOpened += c.progress.opened || 0;
      acc.totalClicked += c.progress.clicked || 0;
      acc.totalReplied += c.progress.replied || 0;
      acc.totalBounced += c.progress.bounced || 0;
      acc.totalUnsubscribed += c.progress.unsubscribed || 0;
      return acc;
    },
    { totalSent: 0, totalOpened: 0, totalClicked: 0, totalReplied: 0, totalBounced: 0, totalUnsubscribed: 0 }
  );

  const totalSent = aggregated.totalSent || 1;

  res.json({
    inboxHealth,
    domains: domains.map((d) => ({
      domain: d.domain,
      status: d.status,
      spf: d.dnsChecks?.spf?.status || "pending",
      dkim: d.dnsChecks?.dkim?.status || "pending",
      dmarc: d.dnsChecks?.dmarc?.status || "pending",
      verifiedAt: d.verifiedAt
    })),
    suppressionStats: suppressionStats.reduce((acc, s) => {
      acc[s._id] = s.count;
      return acc;
    }, {}),
    campaignMetrics: {
      period: "last_30_days",
      ...aggregated,
      openRate: ((aggregated.totalOpened / totalSent) * 100).toFixed(1) + "%",
      clickRate: ((aggregated.totalClicked / totalSent) * 100).toFixed(1) + "%",
      replyRate: ((aggregated.totalReplied / totalSent) * 100).toFixed(1) + "%",
      bounceRate: ((aggregated.totalBounced / totalSent) * 100).toFixed(2) + "%",
      unsubscribeRate: ((aggregated.totalUnsubscribed / totalSent) * 100).toFixed(3) + "%"
    },
    queue: queueMetrics
  });
});

/**
 * GET /api/deliverability/inbox-health
 * Detailed inbox health per sender account
 */
export const getInboxHealth = asyncHandler(async (req, res) => {
  const health = await getInboxHealthSummary(req.user._id);
  res.json({ items: health });
});

/**
 * POST /api/deliverability/inbox/:id/pause
 * Manually pause a sender account
 */
export const pauseInbox = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.findOne({ _id: req.params.id, user: req.user._id });
  if (!profile) return res.status(404).json({ message: "Profile not found." });

  await pauseSender(profile._id, req.body.reason || "Manually paused by user");
  res.json({ ok: true, message: `${profile.name} has been paused.` });
});

/**
 * POST /api/deliverability/inbox/:id/resume
 * Resume a paused sender account
 */
export const resumeInbox = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.findOne({ _id: req.params.id, user: req.user._id });
  if (!profile) return res.status(404).json({ message: "Profile not found." });

  await resumeSender(profile._id);
  res.json({ ok: true, message: `${profile.name} has been resumed.` });
});

/**
 * POST /api/deliverability/blacklist-check
 * Check a domain against RBL/DNSBL lists
 */
export const checkBlacklistStatus = asyncHandler(async (req, res) => {
  const { domain } = req.body;
  if (!domain) return res.status(400).json({ message: "Domain is required." });

  const result = await checkBlacklists(domain.trim().toLowerCase());
  res.json(result);
});

/**
 * GET /api/deliverability/domain/:domain/reputation
 * Get reputation details for a specific domain
 */
export const getDomainReputation = asyncHandler(async (req, res) => {
  const domainName = req.params.domain.toLowerCase();
  const userId = req.user._id;

  // Get domain verification status
  const domainDoc = await Domain.findOne({ user: userId, domain: domainName });

  // Get all SMTP profiles using this domain
  const profiles = await SmtpProfile.find({
    user: userId,
    fromEmail: { $regex: `@${domainName}$`, $options: "i" }
  });

  // Get campaign stats for emails sent from this domain
  const campaigns = await Campaign.find({
    user: userId,
    status: { $in: ["running", "completed", "paused", "stopped"] }
  }).select("progress senderMode smtpProfile");

  // Aggregate stats from profiles
  const domainStats = profiles.reduce(
    (acc, p) => {
      acc.totalSent += p.health.totalSent || 0;
      acc.totalBounced += p.health.totalBounced || 0;
      acc.totalComplaints += p.health.totalComplaints || 0;
      acc.totalOpened += p.health.totalOpened || 0;
      return acc;
    },
    { totalSent: 0, totalBounced: 0, totalComplaints: 0, totalOpened: 0 }
  );

  const totalSent = domainStats.totalSent || 1;

  // Get suppression counts for this domain
  const suppressionCount = await Suppression.countDocuments({
    user: userId,
    email: { $regex: `@${domainName}$`, $options: "i" }
  });

  res.json({
    domain: domainName,
    verified: domainDoc?.status === "verified",
    authentication: {
      spf: domainDoc?.dnsChecks?.spf?.status || "unknown",
      dkim: domainDoc?.dnsChecks?.dkim?.status || "unknown",
      dmarc: domainDoc?.dnsChecks?.dmarc?.status || "unknown"
    },
    senderAccounts: profiles.map((p) => ({
      id: p._id,
      name: p.name,
      email: p.fromEmail,
      healthScore: p.health.score,
      status: p.health.status
    })),
    stats: {
      ...domainStats,
      bounceRate: ((domainStats.totalBounced / totalSent) * 100).toFixed(2) + "%",
      complaintRate: ((domainStats.totalComplaints / totalSent) * 100).toFixed(3) + "%",
      openRate: ((domainStats.totalOpened / totalSent) * 100).toFixed(1) + "%"
    },
    suppressedEmails: suppressionCount,
    overallScore: Math.round(
      profiles.reduce((sum, p) => sum + (p.health.score || 100), 0) / (profiles.length || 1)
    )
  });
});

/**
 * GET /api/deliverability/isp-stats
 * Get per-ISP sending statistics from Redis
 */
export const getISPStatsController = asyncHandler(async (req, res) => {
  const stats = await getISPStats(String(req.user._id));
  res.json({ stats });
});
