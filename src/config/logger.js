import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Structured Logger using Pino
 * 
 * - Development: Pretty-printed, colorized output
 * - Production: JSON format for log aggregation (ELK, CloudWatch, Datadog, etc.)
 * 
 * Usage:
 *   import { logger } from "../config/logger.js";
 *   logger.info({ campaignId, recipients: 100 }, "Campaign started");
 *   logger.error({ err, userId }, "Failed to send email");
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || (isProduction ? "info" : "debug"),
  ...(isProduction
    ? {
        // Production: JSON output, no pretty printing
        formatters: {
          level: (label) => ({ level: label })
        },
        timestamp: pino.stdTimeFunctions.isoTime
      }
    : {
        // Development: Pretty output
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "HH:MM:ss",
            ignore: "pid,hostname"
          }
        }
      })
});

/**
 * Create a child logger with extra context (e.g., request ID, user ID)
 */
export function createChildLogger(context) {
  return logger.child(context);
}

/**
 * Express request logger middleware (replaces morgan)
 */
export function requestLogger(req, res, next) {
  const start = Date.now();

  res.on("finish", () => {
    const duration = Date.now() - start;
    const logData = {
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip
    };

    if (req.user) {
      logData.userId = req.user._id;
    }

    if (res.statusCode >= 500) {
      logger.error(logData, "Request error");
    } else if (res.statusCode >= 400) {
      logger.warn(logData, "Request warning");
    } else if (duration > 1000) {
      logger.warn(logData, "Slow request");
    } else {
      logger.info(logData, "Request completed");
    }
  });

  next();
}
