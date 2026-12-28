import { SenderEmail } from "../models/SenderEmail.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  initiateSenderEmailVerification,
  verifySenderEmailToken
} from "../services/senderVerificationService.js";
import { getGmailAuthUrl, handleGmailCallback } from "../services/gmailService.js";
import { encryptValue } from "../utils/encryption.js";
import { env } from "../config/env.js";

function serialize(doc) {
  return {
    id: doc._id,
    email: doc.email,
    fromName: doc.fromName,
    domain: doc.domain,
    status: doc.status,
    verifiedAt: doc.verifiedAt,
    smtpConfigured: doc.smtpConfigured || false,
    sendMethod: doc.sendMethod || "",
    smtpHost: doc.smtp?.host || "",
    smtpProfile: doc.smtpProfile,
    domainRef: doc.domainRef,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

// GET /api/sender-emails
export const listSenderEmails = asyncHandler(async (req, res) => {
  const emails = await SenderEmail.find({ user: req.user._id })
    .populate("smtpProfile", "name fromEmail host port")
    .populate("domainRef", "domain status")
    .sort({ createdAt: -1 });

  res.json({ items: emails.map(serialize) });
});

// POST /api/sender-emails  — adds email and sends verification
export const addSenderEmail = asyncHandler(async (req, res) => {
  const { email, fromName } = req.body;

  if (!email || !email.trim()) {
    return res.status(400).json({ message: "Email address is required." });
  }

  // Basic email format check
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.trim())) {
    return res.status(400).json({ message: "Please enter a valid email address." });
  }

  const origin = req.get("origin") || env.trackingBaseUrl;

  const senderEmail = await initiateSenderEmailVerification(
    req.user._id,
    email.trim(),
    fromName?.trim() || "",
    origin
  );

  const msg = senderEmail.status === "verified"
    ? `Sender email ${senderEmail.email} has been verified!`
    : `Verification email sent to ${senderEmail.email}. Please check your inbox and click the link.`;

  res.status(201).json({
    item: serialize(senderEmail),
    message: msg
  });
});

// POST /api/sender-emails/:id/resend  — resend verification
export const resendVerification = asyncHandler(async (req, res) => {
  const senderEmail = await SenderEmail.findOne({ _id: req.params.id, user: req.user._id });

  if (!senderEmail) {
    return res.status(404).json({ message: "Sender email not found." });
  }

  if (senderEmail.status === "verified") {
    return res.status(400).json({ message: "This email is already verified." });
  }

  const origin = req.get("origin") || env.trackingBaseUrl;

  const updated = await initiateSenderEmailVerification(
    req.user._id,
    senderEmail.email,
    senderEmail.fromName,
    origin
  );

  res.json({
    item: serialize(updated),
    message: `Verification email resent to ${senderEmail.email}.`
  });
});

// GET /api/sender-emails/verify/:token  — called when user clicks the verification link
export const verifyEmailToken = asyncHandler(async (req, res) => {
  const { token } = req.params;

  try {
    const senderEmail = await verifySenderEmailToken(token);

    // Return an HTML page or redirect
    const frontendUrl = env.corsOrigin;
    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta http-equiv="refresh" content="4;url=${frontendUrl}" />
        <title>Email Verified</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            font-family: Inter, system-ui, sans-serif;
            background: #0a0d14;
            color: #e2e8f0;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
          }
          .card {
            background: #0f1117;
            border: 1px solid #1e2535;
            border-radius: 16px;
            padding: 48px 40px;
            text-align: center;
            max-width: 440px;
            width: 90%;
          }
          .icon {
            width: 64px;
            height: 64px;
            background: rgba(185,107,49,0.15);
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px;
            font-size: 28px;
          }
          h1 { font-size: 22px; font-weight: 700; margin-bottom: 12px; }
          p { color: #94a3b8; line-height: 1.6; margin-bottom: 8px; }
          .email { color: #b96b31; font-weight: 600; }
          .redirect { font-size: 13px; color: #475569; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon">✓</div>
          <h1>Email Verified!</h1>
          <p>Your sender address <span class="email">${senderEmail.email}</span> has been successfully verified.</p>
          <p>You can now use this email to send campaigns.</p>
          <p class="redirect">Redirecting you back to the app in 4 seconds...</p>
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    res.status(400).send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <title>Verification Failed</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            font-family: Inter, system-ui, sans-serif;
            background: #0a0d14;
            color: #e2e8f0;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
          }
          .card {
            background: #0f1117;
            border: 1px solid #1e2535;
            border-radius: 16px;
            padding: 48px 40px;
            text-align: center;
            max-width: 440px;
            width: 90%;
          }
          .icon {
            width: 64px; height: 64px;
            background: rgba(239,68,68,0.1);
            border-radius: 50%;
            display: flex; align-items: center; justify-content: center;
            margin: 0 auto 24px; font-size: 28px;
          }
          h1 { font-size: 22px; font-weight: 700; margin-bottom: 12px; }
          p { color: #94a3b8; line-height: 1.6; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon">✗</div>
          <h1>Verification Failed</h1>
          <p>${err.message}</p>
        </div>
      </body>
      </html>
    `);
  }
});

// PATCH /api/sender-emails/:id  — update fromName or link SMTP profile
export const updateSenderEmail = asyncHandler(async (req, res) => {
  const senderEmail = await SenderEmail.findOne({ _id: req.params.id, user: req.user._id });

  if (!senderEmail) {
    return res.status(404).json({ message: "Sender email not found." });
  }

  const { fromName, smtpProfile } = req.body;
  if (fromName !== undefined) senderEmail.fromName = fromName;
  if (smtpProfile !== undefined) senderEmail.smtpProfile = smtpProfile || undefined;

  await senderEmail.save();
  res.json({ item: serialize(senderEmail) });
});

// PUT /api/sender-emails/:id/smtp  — configure SMTP credentials for this sender
export const configureSenderSmtp = asyncHandler(async (req, res) => {
  const senderEmail = await SenderEmail.findOne({ _id: req.params.id, user: req.user._id });

  if (!senderEmail) {
    return res.status(404).json({ message: "Sender email not found." });
  }

  const { host, port, secure, username, password } = req.body;

  if (!host || !username || !password) {
    return res.status(400).json({ message: "SMTP host, username, and password are required." });
  }

  senderEmail.smtp = {
    host: host.trim(),
    port: Number(port || 587),
    secure: Boolean(secure),
    username: username.trim(),
    encryptedPassword: encryptValue(password)
  };
  senderEmail.smtpConfigured = true;

  await senderEmail.save();
  res.json({ item: serialize(senderEmail), message: "SMTP configured successfully." });
});

// DELETE /api/sender-emails/:id
export const deleteSenderEmail = asyncHandler(async (req, res) => {
  await SenderEmail.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

// GET /api/sender-emails/:id/connect-google — initiate Google OAuth for Gmail API
export const connectGoogle = asyncHandler(async (req, res) => {
  const senderEmail = await SenderEmail.findOne({ _id: req.params.id, user: req.user._id });

  if (!senderEmail) {
    return res.status(404).json({ message: "Sender email not found." });
  }

  const authUrl = getGmailAuthUrl(String(senderEmail._id), String(req.user._id));
  res.json({ authUrl });
});

// GET /api/auth/google/sender-callback — Google OAuth callback
export const googleSenderCallback = asyncHandler(async (req, res) => {
  const { code, state } = req.query;

  if (!code || !state) {
    return res.status(400).send("Missing authorization code.");
  }

  const primaryFrontend = env.corsOrigin.split(",")[0].trim().replace(/\/$/, "");

  try {
    await handleGmailCallback(code, state);

    // Redirect back to frontend verification tab
    res.redirect(`${primaryFrontend}/dashboard/verification?connected=true`);
  } catch (err) {
    res.redirect(`${primaryFrontend}/dashboard/verification?error=${encodeURIComponent(err.message)}`);
  }
});
