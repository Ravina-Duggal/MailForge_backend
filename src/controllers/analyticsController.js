import { Campaign } from "../models/Campaign.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const getAnalytics = asyncHandler(async (req, res) => {
  const campaigns = await Campaign.find({ user: req.user._id }).sort({ createdAt: -1 });

  const summary = campaigns.reduce(
    (accumulator, campaign) => {
      accumulator.totalCampaigns += 1;
      accumulator.totalSent += campaign.progress?.sent || 0;
      accumulator.totalFailed += campaign.progress?.failed || 0;
      accumulator.totalPending += campaign.progress?.pending || 0;
      accumulator.totalOpened += campaign.progress?.opened || 0;
      accumulator.totalReplied += campaign.progress?.replied || 0;
      accumulator.totalBounced += campaign.progress?.bounced || 0;
      return accumulator;
    },
    {
      totalCampaigns: 0,
      totalSent: 0,
      totalFailed: 0,
      totalPending: 0,
      totalOpened: 0,
      totalReplied: 0,
      totalBounced: 0
    }
  );

  const templatePerformance = campaigns.map((campaign) => ({
    campaignId: campaign._id,
    campaignName: campaign.name,
    subjectTemplate: campaign.subjectTemplate,
    sent: campaign.progress?.sent || 0,
    opened: campaign.progress?.opened || 0,
    replied: campaign.progress?.replied || 0,
    bounced: campaign.progress?.bounced || 0
  }));

  res.json({
    summary,
    templatePerformance
  });
});

