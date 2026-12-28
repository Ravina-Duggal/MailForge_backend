import { Campaign } from "../models/Campaign.js";

/**
 * A/B Testing Service
 * 
 * Handles variant assignment, result tracking, and automatic winner selection.
 */

/**
 * Assign an A/B variant to a recipient based on traffic split percentages.
 * Uses weighted random selection.
 */
export function assignVariant(variants) {
  if (!variants || variants.length === 0) return null;
  if (variants.length === 1) return variants[0].name;

  const rand = Math.random() * 100;
  let cumulative = 0;

  for (const variant of variants) {
    cumulative += variant.percentage;
    if (rand <= cumulative) {
      return variant.name;
    }
  }

  // Fallback to last variant
  return variants[variants.length - 1].name;
}

/**
 * Get the template for a specific variant
 */
export function getVariantTemplate(campaign, variantName) {
  if (!campaign.abTest?.enabled || !variantName) {
    return {
      subjectTemplate: campaign.subjectTemplate,
      bodyTemplate: campaign.bodyTemplate
    };
  }

  const variant = campaign.abTest.variants.find((v) => v.name === variantName);
  if (!variant) {
    return {
      subjectTemplate: campaign.subjectTemplate,
      bodyTemplate: campaign.bodyTemplate
    };
  }

  return {
    subjectTemplate: variant.subjectTemplate,
    bodyTemplate: variant.bodyTemplate
  };
}

/**
 * Record a send for the A/B test variant
 */
export async function recordVariantSend(campaignId, variantName) {
  if (!variantName) return;
  await Campaign.updateOne(
    { _id: campaignId, "abTest.variants.name": variantName },
    { $inc: { "abTest.variants.$.sent": 1 } }
  );
}

/**
 * Record an open for the A/B test variant
 */
export async function recordVariantOpen(campaignId, variantName) {
  if (!variantName) return;
  await Campaign.updateOne(
    { _id: campaignId, "abTest.variants.name": variantName },
    { $inc: { "abTest.variants.$.opened": 1 } }
  );
}

/**
 * Record a click for the A/B test variant
 */
export async function recordVariantClick(campaignId, variantName) {
  if (!variantName) return;
  await Campaign.updateOne(
    { _id: campaignId, "abTest.variants.name": variantName },
    { $inc: { "abTest.variants.$.clicked": 1 } }
  );
}

/**
 * Record a reply for the A/B test variant
 */
export async function recordVariantReply(campaignId, variantName) {
  if (!variantName) return;
  await Campaign.updateOne(
    { _id: campaignId, "abTest.variants.name": variantName },
    { $inc: { "abTest.variants.$.replied": 1 } }
  );
}

/**
 * Check if it's time to pick a winner and do so.
 * Called periodically or after each batch.
 */
export async function checkAndPickWinner(campaignId) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign || !campaign.abTest?.enabled || campaign.abTest.winnerVariant) {
    return null; // Already picked or not A/B
  }

  const totalRecipients = campaign.recipients.length;
  const testSize = Math.ceil(totalRecipients * (campaign.abTest.testSize / 100));
  const totalSentInTest = campaign.abTest.variants.reduce((sum, v) => sum + v.sent, 0);

  // Not enough data yet
  if (totalSentInTest < testSize) {
    return null;
  }

  // Pick winner based on criteria
  const criteria = campaign.abTest.winnerCriteria || "open_rate";
  let winner = null;
  let bestScore = -1;

  for (const variant of campaign.abTest.variants) {
    if (variant.sent === 0) continue;

    let score = 0;
    switch (criteria) {
      case "open_rate":
        score = variant.opened / variant.sent;
        break;
      case "click_rate":
        score = variant.clicked / variant.sent;
        break;
      case "reply_rate":
        score = variant.replied / variant.sent;
        break;
    }

    if (score > bestScore) {
      bestScore = score;
      winner = variant.name;
    }
  }

  if (winner) {
    campaign.abTest.winnerVariant = winner;
    campaign.abTest.winnerPickedAt = new Date();
    await campaign.save();
    console.log(`[ABTest] Campaign "${campaign.name}": Winner is variant "${winner}" (${criteria}: ${(bestScore * 100).toFixed(1)}%)`);
  }

  return winner;
}

/**
 * Get A/B test results for a campaign
 */
export function getAbTestResults(campaign) {
  if (!campaign.abTest?.enabled) return null;

  const results = campaign.abTest.variants.map((v) => ({
    name: v.name,
    sent: v.sent,
    opened: v.opened,
    clicked: v.clicked,
    replied: v.replied,
    bounced: v.bounced,
    openRate: v.sent > 0 ? ((v.opened / v.sent) * 100).toFixed(1) + "%" : "0%",
    clickRate: v.sent > 0 ? ((v.clicked / v.sent) * 100).toFixed(1) + "%" : "0%",
    replyRate: v.sent > 0 ? ((v.replied / v.sent) * 100).toFixed(1) + "%" : "0%"
  }));

  return {
    enabled: true,
    winnerCriteria: campaign.abTest.winnerCriteria,
    testSize: campaign.abTest.testSize,
    winner: campaign.abTest.winnerVariant || null,
    winnerPickedAt: campaign.abTest.winnerPickedAt || null,
    variants: results
  };
}
