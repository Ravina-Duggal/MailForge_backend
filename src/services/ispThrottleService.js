import { getRedisConnection } from "../config/redis.js";

/**
 * Per-ISP Throttling Service
 * 
 * Different email providers have different rate limits and sending best practices:
 * - Gmail: ~500/day for new accounts, up to 2000/day for aged accounts
 * - Outlook/Hotmail: ~300/hour recommended
 * - Yahoo: ~500/hour max
 * - Others: General safe limit
 * 
 * This service tracks sends per ISP and delays jobs when limits are approached.
 */

// ISP configurations with recommended sending limits
const ISP_CONFIGS = {
  gmail: {
    domains: ["gmail.com", "googlemail.com"],
    hourlyLimit: 100,
    dailyLimit: 500,
    cooldownMs: 5000, // 5s between sends to same ISP
    name: "Gmail"
  },
  outlook: {
    domains: ["outlook.com", "hotmail.com", "live.com", "msn.com", "outlook.co.uk", "hotmail.co.uk"],
    hourlyLimit: 80,
    dailyLimit: 400,
    cooldownMs: 8000,
    name: "Outlook/Hotmail"
  },
  yahoo: {
    domains: ["yahoo.com", "yahoo.co.uk", "yahoo.co.in", "yahoo.co.jp", "ymail.com", "rocketmail.com"],
    hourlyLimit: 100,
    dailyLimit: 500,
    cooldownMs: 5000,
    name: "Yahoo"
  },
  aol: {
    domains: ["aol.com", "aim.com"],
    hourlyLimit: 80,
    dailyLimit: 300,
    cooldownMs: 8000,
    name: "AOL"
  },
  icloud: {
    domains: ["icloud.com", "me.com", "mac.com"],
    hourlyLimit: 80,
    dailyLimit: 400,
    cooldownMs: 5000,
    name: "iCloud"
  },
  default: {
    domains: [],
    hourlyLimit: 200,
    dailyLimit: 1000,
    cooldownMs: 3000,
    name: "Other"
  }
};

/**
 * Identify which ISP a recipient email belongs to
 */
export function identifyISP(email) {
  if (!email) return "default";
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return "default";

  for (const [ispKey, config] of Object.entries(ISP_CONFIGS)) {
    if (ispKey === "default") continue;
    if (config.domains.includes(domain)) return ispKey;
  }

  return "default";
}

/**
 * Get ISP config for an email
 */
export function getISPConfig(email) {
  const isp = identifyISP(email);
  return { isp, ...ISP_CONFIGS[isp] || ISP_CONFIGS.default };
}

/**
 * Get the Redis key for ISP rate tracking
 */
function getRedisKey(userId, isp, window) {
  return `isp_throttle:${userId}:${isp}:${window}`;
}

/**
 * Check if we can send to this ISP right now, and get recommended delay
 * 
 * @returns {Object} { canSend: boolean, delayMs: number, reason?: string }
 */
export async function checkISPThrottle(userId, recipientEmail) {
  const isp = identifyISP(recipientEmail);
  const config = ISP_CONFIGS[isp] || ISP_CONFIGS.default;

  try {
    const redis = getRedisConnection();
    const hourKey = getRedisKey(userId, isp, "hour");
    const dayKey = getRedisKey(userId, isp, "day");

    const [hourCount, dayCount] = await Promise.all([
      redis.get(hourKey),
      redis.get(dayKey)
    ]);

    const sentThisHour = parseInt(hourCount || "0", 10);
    const sentToday = parseInt(dayCount || "0", 10);

    if (sentToday >= config.dailyLimit) {
      return {
        canSend: false,
        delayMs: 0,
        reason: `Daily limit reached for ${config.name} (${sentToday}/${config.dailyLimit})`
      };
    }

    if (sentThisHour >= config.hourlyLimit) {
      // Wait until next hour
      const ttl = await redis.ttl(hourKey);
      const waitMs = Math.max(ttl * 1000, 60000);
      return {
        canSend: false,
        delayMs: waitMs,
        reason: `Hourly limit reached for ${config.name} (${sentThisHour}/${config.hourlyLimit}), retry in ${Math.ceil(waitMs / 60000)}min`
      };
    }

    // Calculate if we should add cooldown delay
    const lastSentKey = `isp_last_sent:${userId}:${isp}`;
    const lastSent = await redis.get(lastSentKey);
    let cooldownDelay = 0;

    if (lastSent) {
      const elapsed = Date.now() - parseInt(lastSent, 10);
      if (elapsed < config.cooldownMs) {
        cooldownDelay = config.cooldownMs - elapsed;
      }
    }

    return {
      canSend: true,
      delayMs: cooldownDelay,
      isp,
      sentThisHour,
      sentToday,
      limits: { hourly: config.hourlyLimit, daily: config.dailyLimit }
    };
  } catch (err) {
    // If Redis fails, allow sending (fail-open)
    return { canSend: true, delayMs: 0 };
  }
}

/**
 * Record that an email was sent to this ISP
 */
export async function recordISPSend(userId, recipientEmail) {
  const isp = identifyISP(recipientEmail);

  try {
    const redis = getRedisConnection();
    const hourKey = getRedisKey(userId, isp, "hour");
    const dayKey = getRedisKey(userId, isp, "day");
    const lastSentKey = `isp_last_sent:${userId}:${isp}`;

    const pipeline = redis.pipeline();

    // Increment hourly counter (expires in 1 hour)
    pipeline.incr(hourKey);
    pipeline.expire(hourKey, 3600);

    // Increment daily counter (expires in 24 hours)
    pipeline.incr(dayKey);
    pipeline.expire(dayKey, 86400);

    // Record last send time
    pipeline.set(lastSentKey, Date.now().toString(), "EX", 60);

    await pipeline.exec();
  } catch (err) {
    // Non-critical, continue sending
    console.warn(`[ISPThrottle] Failed to record send: ${err.message}`);
  }
}

/**
 * Get ISP send stats for a user (for dashboard)
 */
export async function getISPStats(userId) {
  const stats = {};

  try {
    const redis = getRedisConnection();

    for (const [ispKey, config] of Object.entries(ISP_CONFIGS)) {
      const hourKey = getRedisKey(userId, ispKey, "hour");
      const dayKey = getRedisKey(userId, ispKey, "day");

      const [hourCount, dayCount] = await Promise.all([
        redis.get(hourKey),
        redis.get(dayKey)
      ]);

      const sentThisHour = parseInt(hourCount || "0", 10);
      const sentToday = parseInt(dayCount || "0", 10);

      if (sentThisHour > 0 || sentToday > 0) {
        stats[ispKey] = {
          name: config.name,
          sentThisHour,
          sentToday,
          hourlyLimit: config.hourlyLimit,
          dailyLimit: config.dailyLimit,
          hourlyUsage: ((sentThisHour / config.hourlyLimit) * 100).toFixed(0) + "%",
          dailyUsage: ((sentToday / config.dailyLimit) * 100).toFixed(0) + "%"
        };
      }
    }
  } catch (err) {
    // Return empty stats on error
  }

  return stats;
}
