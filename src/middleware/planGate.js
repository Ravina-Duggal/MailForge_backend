import { getPlanConfig, getLimit } from "../config/plans.js";

/**
 * Middleware factory — gates a route behind a feature check
 * Usage: router.post("/warmup", requireFeature("warmupAccounts"), handler)
 */
export function requireFeature(feature) {
  return (req, res, next) => {
    const plan = req.user?.subscription?.plan || "none";
    const config = getPlanConfig(plan);
    const value = config[feature];

    if (value === false || value === 0) {
      return res.status(402).json({
        message: `This feature requires an upgrade. Available on ${getUpgradePlan(feature)} plan and above.`,
        feature,
        currentPlan: plan,
        upgradeRequired: true
      });
    }

    // Attach plan config to request for further limit checks
    req.planConfig = config;
    next();
  };
}

/**
 * Middleware — checks if user has reached their email sending limit
 */
export function requireEmailQuota(req, res, next) {
  const plan = req.user?.subscription?.plan || "none";
  const config = getPlanConfig(plan);
  const sent = req.user?.emailsSent || 0;

  if (sent >= config.emailsPerMonth) {
    return res.status(402).json({
      message: `Email limit reached (${sent}/${config.emailsPerMonth}). Upgrade your plan to send more.`,
      feature: "emailsPerMonth",
      currentPlan: plan,
      upgradeRequired: true,
      limit: config.emailsPerMonth,
      used: sent
    });
  }

  req.planConfig = config;
  next();
}

/**
 * Middleware — checks sender limit
 */
export function requireSenderQuota(req, res, next) {
  const plan = req.user?.subscription?.plan || "none";
  const config = getPlanConfig(plan);
  req.planConfig = config;
  // Actual count check happens in the controller
  next();
}

function getUpgradePlan(feature) {
  const featureToPlan = {
    aiGenerations: "Basic",
    warmupAccounts: "Basic",
    sequenceSteps: "Basic",
    exportCsv: "Basic",
    abTesting: "Pro",
    inboxRotation: "Pro",
    smartSendTime: "Pro",
    teamMembers: "Pro",
    customDomains: "Basic",
    prioritySupport: "Pro",
    apiAccess: "Enterprise"
  };
  return featureToPlan[feature] || "Basic";
}
