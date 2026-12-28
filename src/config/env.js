import dotenv from "dotenv";

dotenv.config();

const requiredVariables = [
  "MONGODB_URI",
  "JWT_SECRET",
  "ENCRYPTION_SECRET",
  "TRACKING_BASE_URL",
  "GOOGLE_CLIENT_ID"
];

const missingVariables = requiredVariables.filter((key) => !process.env[key]);

if (missingVariables.length > 0) {
  throw new Error(`Missing environment variables: ${missingVariables.join(", ")}`);
}

export const env = {
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  encryptionSecret: process.env.ENCRYPTION_SECRET,
  trackingBaseUrl: process.env.TRACKING_BASE_URL.replace(/\/$/, ""),
  redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET
  },
  defaultSmtp: {
    host: process.env.DEFAULT_SMTP_HOST,
    port: Number(process.env.DEFAULT_SMTP_PORT || 587),
    secure: process.env.DEFAULT_SMTP_SECURE === "true",
    user: process.env.DEFAULT_SMTP_USER,
    pass: process.env.DEFAULT_SMTP_PASS,
    fromName: process.env.DEFAULT_SMTP_FROM_NAME,
    fromEmail: process.env.DEFAULT_SMTP_FROM_EMAIL
  },
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleGmail: {
    clientId: process.env.GOOGLE_GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_GMAIL_CLIENT_SECRET || "",
    redirectUri: process.env.GOOGLE_GMAIL_REDIRECT_URI || "http://localhost:4000/api/sender-emails/google/callback"
  },
  microsoft: {
    clientId: process.env.MICROSOFT_CLIENT_ID || "",
    clientSecret: process.env.MICROSOFT_CLIENT_SECRET || "",
    tenantId: process.env.MICROSOFT_TENANT_ID || "common"
  },
  storage: {
    backend: process.env.STORAGE_BACKEND || "local", // "local" or "s3"
    bucket: process.env.STORAGE_BUCKET || "outreach-uploads",
    region: process.env.STORAGE_REGION || "auto",
    endpoint: process.env.STORAGE_ENDPOINT || "", // e.g. https://xxx.r2.cloudflarestorage.com
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY || "",
    publicUrl: process.env.STORAGE_PUBLIC_URL || "" // e.g. https://cdn.yourdomain.com
  },
  ai: {
    apiKey: process.env.AI_API_KEY || "",
    apiUrl: process.env.AI_API_URL || "https://api.openai.com/v1",
    model: process.env.AI_MODEL || "gpt-4o-mini"
  },
  bypassPaidLimits: process.env.BYPASS_PAID_LIMITS === "true"
};

