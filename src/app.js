import cors from "cors";
import express from "express";

import { env } from "./config/env.js";
import { requestLogger } from "./config/logger.js";
import { generalLimiter, authLimiter } from "./middleware/rateLimiter.js";
import { analyticsRoutes } from "./routes/analyticsRoutes.js";
import { authRoutes } from "./routes/authRoutes.js";
import { campaignRoutes } from "./routes/campaignRoutes.js";
import { domainRoutes } from "./routes/domainRoutes.js";
import { providerConnectionRoutes } from "./routes/providerConnectionRoutes.js";
import { recipientListRoutes } from "./routes/recipientListRoutes.js";
import { resumeRoutes } from "./routes/resumeRoutes.js";
import { senderEmailRoutes } from "./routes/senderEmailRoutes.js";
import { smtpProfileRoutes } from "./routes/smtpProfileRoutes.js";
import { suppressionRoutes } from "./routes/suppressionRoutes.js";
import { templateRoutes } from "./routes/templateRoutes.js";
import { paymentRoutes } from "./routes/paymentRoutes.js";
import { certificateRoutes } from "./routes/certificateRoutes.js";
import { connectionRoutes } from "./routes/connectionRoutes.js";
import { webhookRoutes } from "./routes/webhookRoutes.js";
import { deliverabilityRoutes } from "./routes/deliverabilityRoutes.js";
import { teamRoutes } from "./routes/teamRoutes.js";
import { warmupRoutes } from "./routes/warmupRoutes.js";
import { aiRoutes } from "./routes/aiRoutes.js";
import { adminRoutes } from "./routes/adminRoutes.js";
import { supportRoutes } from "./routes/supportRoutes.js";
import { userProfileRoutes } from "./routes/userProfileRoutes.js";
import { injectTeamContext } from "./middleware/teamContext.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins = env.corsOrigin.split(",").map(o => o.trim().replace(/\/$/, ""));
  
  // Robust global CORS handler for all methods (GET, POST, PUT, PATCH, DELETE, OPTIONS)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const normalizedOrigin = origin.replace(/\/$/, "");
      if (
        allowedOrigins.includes(normalizedOrigin) ||
        allowedOrigins.includes("*") ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)
      ) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader(
          "Access-Control-Allow-Methods",
          "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD"
        );
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization, X-Requested-With, Accept, Origin"
        );
      }
    }

    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }
    next();
  });

  const corsOptions = {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/$/, "");
      if (
        allowedOrigins.includes(normalizedOrigin) ||
        allowedOrigins.includes("*") ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept", "Origin"],
    optionsSuccessStatus: 200
  };

  app.use(cors(corsOptions));
  app.use(express.json({ limit: "10mb" }));
  app.use(requestLogger);

  // Apply general rate limiter to all API routes
  app.use("/api", generalLimiter);

  app.get("/", (req, res) => {
    res.json({ ok: true, service: "MailForge API", version: "1.0.0", status: "running" });
  });

  app.get("/api/health", (req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Apply auth routes
  app.use("/api/auth", authRoutes);

  // Team context middleware (runs for all authenticated routes below)
  app.use("/api", injectTeamContext);

  app.use("/api/teams", teamRoutes);
  app.use("/api/warmup", warmupRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/support", supportRoutes);
  app.use("/api/smtp-profiles", smtpProfileRoutes);
  app.use("/api/templates", templateRoutes);
  app.use("/api/recipient-lists", recipientListRoutes);
  app.use("/api/resumes", resumeRoutes);
  app.use("/api/provider-connections", providerConnectionRoutes);
  app.use("/api/campaigns", campaignRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use("/api/certificates", certificateRoutes);
  app.use("/api/domains", domainRoutes);
  app.use("/api/sender-emails", senderEmailRoutes);
  app.use("/api/suppressions", suppressionRoutes);
  app.use("/api/connections", connectionRoutes);
  app.use("/api/webhooks", webhookRoutes);
  app.use("/api/deliverability", deliverabilityRoutes);
  app.use("/api/user/profile", userProfileRoutes);

  // Serve temporary shared files statically
  app.use("/uploads/temp-shares", express.static("uploads/temp-shares"));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

