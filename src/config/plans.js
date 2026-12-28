/**
 * Plan configuration — all limits and features gated by subscription tier
 */

export const PLANS = {
  none: {
    displayName: "Free",
    price: 0,
    emailsPerMonth: 100,
    verifiedSenders: 1,
    activeCampaigns: 3,
    aiGenerations: 0,
    warmupAccounts: 0,
    sequenceSteps: 0,
    abTesting: false,
    inboxRotation: false,
    smartSendTime: false,
    customDomains: 0,
    teamMembers: 0,
    exportCsv: false,
    deliverabilityDashboard: "basic",
    prioritySupport: false,
    apiAccess: false
  },
  basic: {
    displayName: "Basic",
    price: 999,
    emailsPerMonth: 1000,
    verifiedSenders: 3,
    activeCampaigns: 10,
    aiGenerations: 50,
    warmupAccounts: 1,
    sequenceSteps: 2,
    abTesting: false,
    inboxRotation: false,
    smartSendTime: false,
    customDomains: 1,
    teamMembers: 0,
    exportCsv: true,
    deliverabilityDashboard: "full",
    prioritySupport: false,
    apiAccess: false
  },
  pro: {
    displayName: "Pro",
    price: 2499,
    emailsPerMonth: 5000,
    verifiedSenders: 10,
    activeCampaigns: 1000000,
    aiGenerations: 1000000,
    warmupAccounts: 5,
    sequenceSteps: 1000000,
    abTesting: true,
    inboxRotation: true,
    smartSendTime: true,
    customDomains: 3,
    teamMembers: 3,
    exportCsv: true,
    deliverabilityDashboard: "full",
    prioritySupport: true,
    apiAccess: false
  },
  enterprise: {
    displayName: "Enterprise",
    price: 4999,
    emailsPerMonth: 1000000,
    verifiedSenders: 1000000,
    activeCampaigns: 1000000,
    aiGenerations: 1000000,
    warmupAccounts: 1000000,
    sequenceSteps: 1000000,
    abTesting: true,
    inboxRotation: true,
    smartSendTime: true,
    customDomains: 1000000,
    teamMembers: 1000000,
    exportCsv: true,
    deliverabilityDashboard: "full",
    prioritySupport: true,
    apiAccess: true
  }
};

// Backward compatibility
export const PLAN_LIMITS = {
  none: PLANS.none.emailsPerMonth,
  basic: PLANS.basic.emailsPerMonth,
  standard: PLANS.pro.emailsPerMonth, // legacy "standard" maps to "pro"
  pro: PLANS.pro.emailsPerMonth,
  premium: PLANS.enterprise.emailsPerMonth,
  enterprise: PLANS.enterprise.emailsPerMonth
};

import { env } from "./env.js";

/**
 * Get plan config for a user
 */
export function getPlanConfig(planName) {
  if (env.bypassPaidLimits) {
    return PLANS.enterprise;
  }
  return PLANS[planName] || PLANS.none;
}

/**
 * Check if a feature is available for a plan
 */
export function hasFeature(planName, feature) {
  const plan = getPlanConfig(planName);
  const value = plan[feature];
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value > 0;
  return !!value;
}

/**
 * Get limit for a specific feature
 */
export function getLimit(planName, feature) {
  const plan = getPlanConfig(planName);
  return plan[feature] ?? 0;
}
