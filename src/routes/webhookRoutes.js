import { Router } from "express";
import {
  handleBounceWebhook,
  handleSesWebhook,
  handleMailgunWebhook,
  handleSendgridWebhook
} from "../controllers/webhookController.js";

export const webhookRoutes = Router();

// These are public endpoints - providers call them without auth
// In production, validate signatures (SES, Mailgun, SendGrid all sign their webhooks)
webhookRoutes.post("/bounce", handleBounceWebhook);
webhookRoutes.post("/ses", handleSesWebhook);
webhookRoutes.post("/mailgun", handleMailgunWebhook);
webhookRoutes.post("/sendgrid", handleSendgridWebhook);
