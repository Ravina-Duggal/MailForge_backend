import { z } from "zod";

const recipientSchema = z.object({
  name: z.string().optional().default(""),
  email: z.string().email("Valid recipient email required"),
  title: z.string().optional().default(""),
  company: z.string().optional().default("")
});

const rateLimitSchema = z.object({
  batchSize: z.number().int().min(1).max(100).optional().default(20),
  pauseBetweenBatchesMs: z.number().int().min(0).max(120000).optional().default(15000),
  hourlyLimit: z.number().int().min(1).max(1000).optional().default(80),
  humanLike: z.boolean().optional().default(false)
});

const warmupSchema = z.object({
  enabled: z.boolean().optional().default(false),
  startRate: z.number().int().min(1).max(100).optional().default(10)
});

const oneTimeSenderSchema = z.object({
  fromName: z.string().optional(),
  fromEmail: z.string().email("Valid sender email required"),
  host: z.string().min(1, "SMTP host required"),
  port: z.number().int().min(1).max(65535).optional().default(587),
  secure: z.boolean().optional().default(false),
  username: z.string().min(1, "SMTP username required"),
  password: z.string().min(1, "SMTP password required")
});

const sequenceStepSchema = z.object({
  subjectTemplate: z.string().min(1, "Subject template required"),
  bodyTemplate: z.string().min(1, "Body template required"),
  delayHours: z.number().min(0.5).max(720),
  step: z.number().int().min(2).max(20)
});

export const createCampaignSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  subjectTemplate: z.string().min(1, "Subject is required").max(500),
  bodyTemplate: z.string().min(1, "Body is required").max(50000),
  sequences: z.array(sequenceStepSchema).optional().default([]),
  senderMode: z.enum(["smtpProfile", "oneTimeSmtp", "providerConnection", "rotation"]),
  smtpProfileId: z.string().optional(),
  providerConnectionId: z.string().optional(),
  senderAccountIds: z.array(z.string()).optional().default([]),
  oneTimeSender: oneTimeSenderSchema.optional(),
  resumeId: z.string().optional(),
  attachmentIds: z.array(z.string()).optional().default([]),
  recipients: z.array(recipientSchema).min(1, "At least one recipient required").max(50000),
  rateLimit: rateLimitSchema.optional(),
  warmup: warmupSchema.optional(),
  scheduledFor: z.string().datetime().optional()
});

export const previewCampaignSchema = z.object({
  subject: z.string().min(1).max(500),
  body: z.string().min(1).max(50000),
  recipient: z.object({
    name: z.string().optional(),
    email: z.string().optional(),
    title: z.string().optional(),
    company: z.string().optional()
  }).optional()
});

export const validateContentSchema = z.object({
  subject: z.string().min(1).max(500),
  body: z.string().min(1).max(50000)
});

export const ingestEventSchema = z.object({
  email: z.string().email("Valid email required"),
  type: z.enum(["reply", "bounce", "complaint"])
});
