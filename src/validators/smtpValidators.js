import { z } from "zod";

export const createSmtpProfileSchema = z.object({
  name: z.string().min(1, "Profile name required").max(100),
  fromName: z.string().max(100).optional().default(""),
  fromEmail: z.string().email("Valid sender email required"),
  host: z.string().min(1, "SMTP host required"),
  port: z.number().int().min(1).max(65535).optional().default(587),
  secure: z.boolean().optional().default(false),
  username: z.string().min(1, "SMTP username required"),
  password: z.string().min(1, "SMTP password required"),
  dailyLimit: z.number().int().min(0).optional().default(0),
  hourlyLimit: z.number().int().min(0).optional().default(0)
});

export const updateSmtpProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  fromName: z.string().max(100).optional(),
  fromEmail: z.string().email().optional(),
  host: z.string().min(1).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  username: z.string().min(1).optional(),
  password: z.string().min(1).optional(),
  dailyLimit: z.number().int().min(0).optional(),
  hourlyLimit: z.number().int().min(0).optional()
});

export const testSmtpCredentialsSchema = z.object({
  host: z.string().min(1, "SMTP host required"),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean().optional().default(false),
  username: z.string().min(1, "Username required"),
  password: z.string().min(1, "Password required")
});
