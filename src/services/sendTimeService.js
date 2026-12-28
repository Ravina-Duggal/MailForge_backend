/**
 * Smart Send-Time Optimization Service
 * 
 * Calculates optimal send delay for each email based on:
 * - Recipient's timezone (inferred from email domain when possible)
 * - Campaign's configured send window
 * - Allowed send days
 */

// Domain → Timezone mapping for common providers
const DOMAIN_TIMEZONE_MAP = {
  // India
  "gmail.com": null, // global, can't determine
  "yahoo.com": null,
  "outlook.com": null,
  "hotmail.com": null,
  // Country-specific
  "yahoo.co.uk": "Europe/London",
  "yahoo.co.in": "Asia/Kolkata",
  "yahoo.co.jp": "Asia/Tokyo",
  "hotmail.co.uk": "Europe/London",
  "rediffmail.com": "Asia/Kolkata",
  "mail.ru": "Europe/Moscow",
  "yandex.ru": "Europe/Moscow",
  "gmx.de": "Europe/Berlin",
  "web.de": "Europe/Berlin",
  "qq.com": "Asia/Shanghai",
  "163.com": "Asia/Shanghai",
  "naver.com": "Asia/Seoul"
};

/**
 * Get the current hour in a given timezone
 */
function getCurrentHourInTimezone(timezone) {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false
    });
    return parseInt(formatter.format(now), 10);
  } catch {
    return new Date().getUTCHours();
  }
}

/**
 * Get the current day of week (0=Sun, 6=Sat) in a timezone
 */
function getCurrentDayInTimezone(timezone) {
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short"
    });
    const day = formatter.format(now);
    const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return dayMap[day] ?? new Date().getDay();
  } catch {
    return new Date().getDay();
  }
}

/**
 * Infer timezone from email domain (best effort)
 */
export function inferTimezone(email) {
  if (!email) return null;
  const domain = email.split("@")[1]?.toLowerCase();
  return DOMAIN_TIMEZONE_MAP[domain] || null;
}

/**
 * Calculate the delay in milliseconds to send an email within the optimal window.
 * 
 * @param {Object} opts
 * @param {string} opts.recipientEmail - Recipient's email for timezone inference
 * @param {Object} opts.sendTimeConfig - Campaign's sendTimeOptimization config
 * @returns {number} Delay in milliseconds (0 = send immediately)
 */
export function calculateSendDelay({ recipientEmail, sendTimeConfig }) {
  if (!sendTimeConfig?.enabled) return 0;

  const timezone = inferTimezone(recipientEmail) || sendTimeConfig.timezone || "UTC";
  const windowStart = sendTimeConfig.windowStart ?? 9;
  const windowEnd = sendTimeConfig.windowEnd ?? 17;
  const sendDays = sendTimeConfig.sendDays || [1, 2, 3, 4, 5];

  const currentHour = getCurrentHourInTimezone(timezone);
  const currentDay = getCurrentDayInTimezone(timezone);

  // Check if we're within the send window right now
  const isInWindow = currentHour >= windowStart && currentHour < windowEnd;
  const isOnSendDay = sendDays.includes(currentDay);

  if (isInWindow && isOnSendDay) {
    // We're in the window — send with a small random jitter (0-10 min)
    return Math.floor(Math.random() * 10 * 60 * 1000);
  }

  // Calculate delay to next valid send window
  let hoursToWait = 0;

  if (!isOnSendDay || currentHour >= windowEnd) {
    // Need to wait for next send day
    let daysAhead = 1;
    let nextDay = (currentDay + 1) % 7;

    while (!sendDays.includes(nextDay) && daysAhead < 8) {
      daysAhead++;
      nextDay = (currentDay + daysAhead) % 7;
    }

    // Hours until start of next valid day's window
    const hoursLeftToday = 24 - currentHour;
    hoursToWait = hoursLeftToday + (daysAhead - 1) * 24 + windowStart;
  } else if (currentHour < windowStart) {
    // Same day, but window hasn't started yet
    hoursToWait = windowStart - currentHour;
  }

  // Add small random jitter (0-30 min) to avoid burst at window start
  const jitterMs = Math.floor(Math.random() * 30 * 60 * 1000);
  const delayMs = hoursToWait * 60 * 60 * 1000 + jitterMs;

  return delayMs;
}

/**
 * Get the next available send time for display purposes
 */
export function getNextSendTime(sendTimeConfig) {
  if (!sendTimeConfig?.enabled) return null;

  const timezone = sendTimeConfig.timezone || "UTC";
  const windowStart = sendTimeConfig.windowStart ?? 9;
  const sendDays = sendTimeConfig.sendDays || [1, 2, 3, 4, 5];

  const currentHour = getCurrentHourInTimezone(timezone);
  const currentDay = getCurrentDayInTimezone(timezone);
  const windowEnd = sendTimeConfig.windowEnd ?? 17;

  const isInWindow = currentHour >= windowStart && currentHour < windowEnd;
  const isOnSendDay = sendDays.includes(currentDay);

  if (isInWindow && isOnSendDay) {
    return { status: "in_window", message: "Currently within send window" };
  }

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let daysAhead = 0;
  let nextDay = currentDay;

  if (!isOnSendDay || currentHour >= windowEnd) {
    daysAhead = 1;
    nextDay = (currentDay + 1) % 7;
    while (!sendDays.includes(nextDay) && daysAhead < 8) {
      daysAhead++;
      nextDay = (currentDay + daysAhead) % 7;
    }
  }

  return {
    status: "waiting",
    nextDay: dayNames[nextDay],
    nextHour: `${windowStart}:00`,
    timezone,
    message: `Next send window: ${dayNames[nextDay]} at ${windowStart}:00 ${timezone}`
  };
}
