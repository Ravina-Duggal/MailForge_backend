import { SmtpProfile } from "../models/SmtpProfile.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { decryptValue } from "../utils/encryption.js";
import { testSmtpConnection } from "../services/senderVerificationService.js";

// POST /api/smtp-profiles/:id/test
export const testSmtpProfile = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.findOne({ _id: req.params.id, user: req.user._id });

  if (!profile) {
    return res.status(404).json({ message: "SMTP profile not found." });
  }

  const password = decryptValue(profile.encryptedPassword);

  const result = await testSmtpConnection({
    host: profile.host,
    port: profile.port,
    secure: profile.secure,
    username: profile.username,
    password
  });

  // Update verification status on the profile
  profile.isVerified = result.success;
  profile.lastVerifiedAt = new Date();
  await profile.save();

  res.json(result);
});

// POST /api/smtp-profiles/test-credentials  — test without saving (one-time credentials)
export const testSmtpCredentials = asyncHandler(async (req, res) => {
  const { host, port, secure, username, password } = req.body;

  if (!host || !username || !password) {
    return res.status(400).json({ message: "host, username, and password are required." });
  }

  const result = await testSmtpConnection({ host, port, secure, username, password });
  res.json(result);
});
