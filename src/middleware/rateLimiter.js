import rateLimit from "express-rate-limit";

/**
 * General API rate limiter - applies to all routes
 * 100 requests per minute per IP
 */
export const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many requests. Please try again in a minute."
  }
});

/**
 * Strict rate limiter for auth routes
 * 10 attempts per 15 minutes per IP
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many authentication attempts. Please try again later."
  }
});

/**
 * Campaign creation limiter
 * 20 campaigns per hour per IP
 */
export const campaignLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Campaign creation limit reached. Please try again later."
  }
});

/**
 * Email sending/trigger limiter
 * 5 sends per minute per IP (for manual triggers)
 */
export const sendLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many send requests. Please slow down."
  }
});
