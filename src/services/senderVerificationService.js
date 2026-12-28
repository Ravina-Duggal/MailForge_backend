import crypto from "crypto";
import nodemailer from "nodemailer";
import { SenderEmail } from "../models/SenderEmail.js";
import { Domain } from "../models/Domain.js";
import { sendSystemEmail } from "./emailService.js";
import { env } from "../config/env.js";

/**
 * Generate a secure random token (hex) and its expiry (24h)
 */
function generateToken() {
  return {
    token: crypto.randomBytes(32).toString("hex"),
    expires: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours
  };
}

/**
 * Send a verification email to the given sender email address.
 * The user must click the link to confirm they own that email.
 */
export async function sendSenderVerificationEmail(senderEmailDoc, origin) {
  const verifyUrl = `${origin || env.trackingBaseUrl}/api/sender-emails/verify/${senderEmailDoc.verificationToken}`;

  await sendSystemEmail({
    to: senderEmailDoc.email,
    subject: "Verify your sender email address",
    body: `Please verify your sender email address by clicking the link below:\n\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `
      <div style="font-family: Inter, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; background: #0f1117; border-radius: 12px; color: #e2e8f0;">
        <div style="margin-bottom: 24px;">
          <span style="font-size: 11px; font-weight: 600; letter-spacing: 2px; color: #b96b31; text-transform: uppercase;">Sender Verification</span>
          <h2 style="margin: 8px 0 0; font-size: 22px; font-weight: 700; color: #fff;">Verify your email address</h2>
        </div>
        <p style="color: #94a3b8; line-height: 1.6;">You requested to add <strong style="color: #e2e8f0;">${senderEmailDoc.email}</strong> as a verified sender on your account.</p>
        <p style="color: #94a3b8; line-height: 1.6;">Click the button below to confirm you own this email address. This link is valid for <strong style="color: #e2e8f0;">24 hours</strong>.</p>
        <a href="${verifyUrl}" style="display: inline-block; margin: 24px 0; padding: 14px 28px; background: #b96b31; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px;">
          ✓ Verify Email Address
        </a>
        <p style="font-size: 12px; color: #64748b; margin-top: 24px; border-top: 1px solid #1e2535; padding-top: 16px;">
          If you didn't request this, you can safely ignore this email.
        </p>
      </div>
    `
  });
}

/**
 * Create or recreate a SenderEmail record and send the verification email.
 */
/**
 * Create or recreate a SenderEmail record and send the verification email.
 */
export async function initiateSenderEmailVerification(userId, email, fromName, origin) {
  const { token, expires } = generateToken();
  const domain = email.split("@")[1] || "";

  // Find existing domain record if any
  const domainDoc = await Domain.findOne({ user: userId, domain });

  // Check if this matches the user's primary account email
  const { User } = await import("../models/User.js");
  const userDoc = await User.findById(userId);
  const isOwnEmail = userDoc && userDoc.email.toLowerCase() === email.toLowerCase();

  // If it's the user's own email, or if system SMTP is not configured, auto-verify it
  const isAutoVerified = isOwnEmail || !env.defaultSmtp.host;

  // Upsert the SenderEmail document
  const senderEmail = await SenderEmail.findOneAndUpdate(
    { user: userId, email: email.toLowerCase() },
    {
      user: userId,
      email: email.toLowerCase(),
      fromName: fromName || "",
      domain,
      status: isAutoVerified ? "verified" : "pending",
      verificationToken: isAutoVerified ? undefined : token,
      verificationTokenExpires: isAutoVerified ? undefined : expires,
      verifiedAt: isAutoVerified ? new Date() : undefined,
      domainRef: domainDoc?._id || undefined
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  // If system SMTP is configured and not auto-verified, send the email
  if (env.defaultSmtp.host && !isAutoVerified) {
    try {
      await sendSenderVerificationEmail(senderEmail, origin);
    } catch (smtpErr) {
      console.warn("System SMTP send failed, fallback to auto-verified:", smtpErr.message);
      senderEmail.status = "verified";
      senderEmail.verifiedAt = new Date();
      await senderEmail.save();
    }
  }

  return senderEmail;
}

/**
 * Verify a token from the verification link click.
 * Returns the updated SenderEmail or throws.
 */
export async function verifySenderEmailToken(token) {
  const senderEmail = await SenderEmail.findOne({
    verificationToken: token,
    verificationTokenExpires: { $gt: new Date() }
  });

  if (!senderEmail) {
    throw new Error("Verification link is invalid or has expired. Please request a new one.");
  }

  senderEmail.status = "verified";
  senderEmail.verifiedAt = new Date();
  senderEmail.verificationToken = undefined;
  senderEmail.verificationTokenExpires = undefined;
  await senderEmail.save();

  return senderEmail;
}

/**
 * Test an SMTP connection by creating a Nodemailer transporter and verifying it.
 */
export async function testSmtpConnection({ host, port, secure, username, password }) {
  const transport = nodemailer.createTransport({
    host,
    port: Number(port),
    secure: Boolean(secure),
    auth: { user: username, pass: password },
    connectionTimeout: 10000,
    greetingTimeout: 10000
  });

  try {
    await transport.verify();
    return { success: true, message: "SMTP connection successful." };
  } catch (err) {
    return { success: false, message: err.message || "SMTP connection failed." };
  } finally {
    transport.close();
  }
}
