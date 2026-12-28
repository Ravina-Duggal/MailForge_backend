import { User } from "../models/User.js";
import { Campaign } from "../models/Campaign.js";
import { Transaction } from "../models/Transaction.js";
import { SenderEmail } from "../models/SenderEmail.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getRedisConnection } from "../config/redis.js";

/**
 * GET /api/admin/overview — platform stats
 */
export const getOverview = asyncHandler(async (req, res) => {
  const [
    totalUsers,
    totalEmailsSent,
    activeCampaigns,
    subscriptionStats,
    revenueTotal
  ] = await Promise.all([
    User.countDocuments(),
    User.aggregate([{ $group: { _id: null, total: { $sum: "$emailsSent" } } }]),
    Campaign.countDocuments({ status: { $in: ["running", "queued"] } }),
    User.aggregate([
      { $group: { _id: "$subscription.plan", count: { $sum: 1 } } }
    ]),
    Transaction.aggregate([
      { $match: { status: "captured" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ])
  ]);

  const thisMonth = new Date();
  thisMonth.setDate(1);
  thisMonth.setHours(0, 0, 0, 0);

  const monthlyRevenue = await Transaction.aggregate([
    { $match: { status: "captured", createdAt: { $gte: thisMonth } } },
    { $group: { _id: null, total: { $sum: "$amount" } } }
  ]);

  res.json({
    totalUsers,
    totalEmailsSent: totalEmailsSent[0]?.total || 0,
    activeCampaigns,
    subscriptions: subscriptionStats.reduce((acc, s) => { acc[s._id || "none"] = s.count; return acc; }, {}),
    revenue: {
      total: revenueTotal[0]?.total || 0,
      thisMonth: monthlyRevenue[0]?.total || 0
    }
  });
});

/**
 * GET /api/admin/users — paginated user list
 */
export const listUsers = asyncHandler(async (req, res) => {
  const { page = 1, limit = 50, search = "" } = req.query;
  const skip = (Number(page) - 1) * Number(limit);

  const query = search
    ? { $or: [{ name: { $regex: search, $options: "i" } }, { email: { $regex: search, $options: "i" } }] }
    : {};

  const [users, total] = await Promise.all([
    User.find(query)
      .select("name email subscription emailsSent isAdmin isSuspended createdAt lastLoginAt")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    User.countDocuments(query)
  ]);

  res.json({ users, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
});

/**
 * GET /api/admin/users/:id — full user detail
 */
export const getUserDetail = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select("-passwordHash -resetPasswordToken");

  if (!user) return res.status(404).json({ message: "User not found." });

  const [campaigns, senders, payments] = await Promise.all([
    Campaign.find({ user: user._id }).select("name status progress createdAt").sort({ createdAt: -1 }).limit(20),
    SenderEmail.find({ user: user._id }).select("email status sendMethod smtpConfigured"),
    Transaction.find({ userId: user._id }).sort({ createdAt: -1 }).limit(10)
  ]);

  res.json({ user, campaigns, senders, payments });
});

/**
 * PATCH /api/admin/users/:id — admin actions on user
 */
export const updateUser = asyncHandler(async (req, res) => {
  const { action, plan, credits } = req.body;
  const user = await User.findById(req.params.id);

  if (!user) return res.status(404).json({ message: "User not found." });

  if (action === "suspend") {
    user.isSuspended = true;
    // Pause all running campaigns
    await Campaign.updateMany(
      { user: user._id, status: { $in: ["running", "queued"] } },
      { status: "paused", pausedAt: new Date() }
    );
  } else if (action === "unsuspend") {
    user.isSuspended = false;
  } else if (action === "changePlan") {
    if (plan) {
      user.subscription.plan = plan;
      user.subscription.expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    }
  } else if (action === "addCredits") {
    user.emailsSent = Math.max(0, (user.emailsSent || 0) - Number(credits || 0));
  } else if (action === "makeAdmin") {
    user.isAdmin = true;
  } else if (action === "removeAdmin") {
    user.isAdmin = false;
  }

  await user.save();
  res.json({ user });
});

/**
 * DELETE /api/admin/users/:id
 */
export const deleteUser = asyncHandler(async (req, res) => {
  const userId = req.params.id;

  // Don't allow deleting yourself
  if (String(req.user._id) === userId) {
    return res.status(400).json({ message: "Cannot delete your own account." });
  }

  await Promise.all([
    Campaign.deleteMany({ user: userId }),
    SenderEmail.deleteMany({ user: userId }),
    Transaction.deleteMany({ userId }),
    User.findByIdAndDelete(userId)
  ]);

  res.status(204).send();
});

/**
 * GET /api/admin/revenue — revenue stats
 */
export const getRevenue = asyncHandler(async (req, res) => {
  const transactions = await Transaction.find({ status: "captured" })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate("userId", "name email");

  const dailyRevenue = await Transaction.aggregate([
    { $match: { status: "captured" } },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    { $sort: { _id: -1 } },
    { $limit: 30 }
  ]);

  res.json({ transactions, dailyRevenue });
});

/**
 * GET /api/admin/campaigns — all campaigns across users
 */
export const listAllCampaigns = asyncHandler(async (req, res) => {
  const { status, search, page = 1, limit = 50 } = req.query;
  const skip = (Number(page) - 1) * Number(limit);

  const query = {};
  if (status) query.status = status;

  const campaigns = await Campaign.find(query)
    .populate("user", "name email")
    .select("name status progress createdAt user")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(Number(limit));

  const total = await Campaign.countDocuments(query);

  res.json({ campaigns, total, page: Number(page) });
});

/**
 * POST /api/admin/campaigns/:id/pause — admin pauses any campaign
 */
export const adminPauseCampaign = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findById(req.params.id);
  if (!campaign) return res.status(404).json({ message: "Campaign not found." });

  campaign.status = "paused";
  campaign.pausedAt = new Date();
  await campaign.save();

  res.json({ message: "Campaign paused by admin.", campaign });
});

/**
 * POST /api/admin/campaigns/:id/stop — admin stops any campaign
 */
export const adminStopCampaign = asyncHandler(async (req, res) => {
  const campaign = await Campaign.findById(req.params.id);
  if (!campaign) return res.status(404).json({ message: "Campaign not found." });

  campaign.recipients.forEach(r => {
    if (r.status === "pending") {
      r.status = "cancelled";
      r.error = "Campaign stopped by admin.";
    }
  });
  campaign.status = "stopped";
  campaign.stoppedAt = new Date();
  await campaign.save();

  res.json({ message: "Campaign stopped by admin.", campaign });
});

/**
 * GET /api/admin/system-health
 */
export const getSystemHealth = asyncHandler(async (req, res) => {
  const health = { redis: "unknown", mongodb: "connected", bullmq: {} };

  // Redis check
  try {
    const redis = getRedisConnection();
    await redis.ping();
    health.redis = "connected";
  } catch {
    health.redis = "disconnected";
  }

  // BullMQ queue stats
  try {
    const redis = getRedisConnection();
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      redis.llen("bull:email-sending:wait"),
      redis.llen("bull:email-sending:active"),
      redis.zcard("bull:email-sending:completed"),
      redis.zcard("bull:email-sending:failed"),
      redis.zcard("bull:email-sending:delayed")
    ]);
    health.bullmq = { waiting, active, completed, failed, delayed };
  } catch {
    health.bullmq = { error: "Unable to fetch queue metrics" };
  }

  res.json(health);
});
