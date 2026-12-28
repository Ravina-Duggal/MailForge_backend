import crypto from "crypto";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";

import { User } from "../models/User.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { signToken } from "../utils/jwt.js";
import { ensureDefaultTemplateForUser } from "../services/seedService.js";
import { env } from "../config/env.js";
import { sendSystemEmail } from "../services/emailService.js";
import { PLAN_LIMITS, getPlanConfig } from "../config/plans.js";

function buildAuthPayload(user) {
  let plan = user.subscription?.plan || "none";
  let subscription = user.subscription;

  if (env.bypassPaidLimits) {
    plan = "enterprise";
    subscription = {
      plan: "enterprise",
      status: "active",
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    };
  }

  const config = getPlanConfig(plan);
  const baseLimit = PLAN_LIMITS[plan] || 100;
  const bonusCredits = (plan !== "none") ? 100 : 0;
  const totalLimit = baseLimit + bonusCredits;

  console.log(`[Auth] Calculating limit for ${user.email}: Plan=${plan}, Base=${baseLimit}, Bonus=${bonusCredits}, Total=${totalLimit}`);

  return {
    token: signToken(user._id),
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      subscription,
      emailsSent: user.emailsSent,
      emailLimit: totalLimit,
      planConfig: config,
      isAdmin: user.isAdmin || false,
      bypassPaidLimits: env.bypassPaidLimits
    }
  };
}

const googleClient = new OAuth2Client(env.googleClientId);

export const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ message: "Name, email, and password are required." });
  }

  const existingUser = await User.findOne({ email: email.toLowerCase() });

  if (existingUser) {
    return res.status(409).json({ message: "An account with this email already exists." });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email,
    passwordHash
  });

  await ensureDefaultTemplateForUser(user._id);

  res.status(201).json(buildAuthPayload(user));
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: String(email || "").toLowerCase() });

  if (!user) {
    return res.status(401).json({ message: "Invalid email or password." });
  }

  const passwordMatches = await bcrypt.compare(password || "", user.passwordHash);

  if (!passwordMatches) {
    return res.status(401).json({ message: "Invalid email or password." });
  }

  await ensureDefaultTemplateForUser(user._id);

  user.lastLoginAt = new Date();
  await user.save();

  res.json(buildAuthPayload(user));
});

export const googleLogin = asyncHandler(async (req, res) => {
  const { credential } = req.body;

  if (!credential) {
    return res.status(400).json({ message: "Google credential is required." });
  }

  try {
    const audiences = [env.googleClientId, env.googleGmail.clientId].filter(Boolean);
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: audiences.length === 1 ? audiences[0] : audiences
    });

    const payload = ticket.getPayload();
    const { sub: googleId, name, email, email_verified } = payload;

    if (!email_verified) {
      return res.status(401).json({ message: "Google email not verified." });
    }

    let user = await User.findOne({ 
      $or: [
        { googleId },
        { email: email.toLowerCase() }
      ]
    });

    if (!user) {
      user = await User.create({
        name,
        email: email.toLowerCase(),
        googleId,
        // No passwordHash for Google users
      });
    } else if (!user.googleId) {
      // Link existing email account to Google ID
      user.googleId = googleId;
      await user.save();
    }

    await ensureDefaultTemplateForUser(user._id);

    res.json(buildAuthPayload(user));
  } catch (error) {
    console.error("Google Auth Error:", error);
    res.status(401).json({ message: "Invalid Google token." });
  }
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email });

  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  // Generate random token
  const token = crypto.randomBytes(20).toString("hex");
  user.resetPasswordToken = token;
  user.resetPasswordExpires = Date.now() + 3600000; // 1 hour
  await user.save();

  const resetUrl = `${req.get("origin")}/reset-password/${token}`;

  await sendSystemEmail({
    to: user.email,
    subject: "Password Reset Request",
    body: `You are receiving this because you (or someone else) have requested the reset of the password for your account.\n\n` +
      `Please click on the following link, or paste this into your browser to complete the process:\n\n` +
      `${resetUrl}\n\n` +
      `If you did not request this, please ignore this email and your password will remain unchanged.\n`,
    html: `
      <div style="font-family: sans-serif; line-height: 1.5; color: #333;">
        <h2>Password Reset Request</h2>
        <p>You requested a password reset for your HI HR Mailer account.</p>
        <p>Click the button below to reset your password. This link is valid for 1 hour.</p>
        <a href="${resetUrl}" style="display: inline-block; padding: 12px 24px; background: #b96b31; color: white; text-decoration: none; border-radius: 8px; font-weight: bold; margin: 20px 0;">Reset Password</a>
        <p>If you did not request this, please ignore this email.</p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
        <p style="font-size: 0.8rem; color: #666;">If the button above doesn't work, copy and paste this URL into your browser:</p>
        <p style="font-size: 0.8rem; color: #666;">${resetUrl}</p>
      </div>
    `
  });

  res.json({ message: "Reset email sent successfully." });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;

  const user = await User.findOne({
    resetPasswordToken: token,
    resetPasswordExpires: { $gt: Date.now() }
  });

  if (!user) {
    return res.status(400).json({ message: "Password reset token is invalid or has expired." });
  }

  user.passwordHash = await bcrypt.hash(password, 10);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  res.json({ message: "Password has been reset successfully." });
});

export const me = asyncHandler(async (req, res) => {
  await ensureDefaultTemplateForUser(req.user._id);
  const payload = buildAuthPayload(req.user);
  res.json({
    user: {
      ...payload.user,
      activeTeam: req.user.activeTeam || null
    }
  });
});

/**
 * Microsoft OAuth Login
 * Frontend obtains an access token from MSAL, sends it here.
 * We verify it by calling MS Graph /me endpoint.
 */
export const microsoftLogin = asyncHandler(async (req, res) => {
  const { accessToken } = req.body;

  if (!accessToken) {
    return res.status(400).json({ message: "Microsoft access token is required." });
  }

  try {
    // Verify token by calling Microsoft Graph API
    const { default: axios } = await import("axios");
    const graphResponse = await axios.get("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    const { id: microsoftId, displayName, mail, userPrincipalName } = graphResponse.data;
    const email = (mail || userPrincipalName || "").toLowerCase();

    if (!email) {
      return res.status(400).json({ message: "Could not retrieve email from Microsoft account." });
    }

    let user = await User.findOne({
      $or: [
        { microsoftId },
        { email }
      ]
    });

    if (!user) {
      user = await User.create({
        name: displayName || email.split("@")[0],
        email,
        microsoftId
      });
    } else if (!user.microsoftId) {
      // Link existing account to Microsoft ID
      user.microsoftId = microsoftId;
      await user.save();
    }

    await ensureDefaultTemplateForUser(user._id);

    res.json(buildAuthPayload(user));
  } catch (error) {
    console.error("Microsoft Auth Error:", error.response?.data || error.message);
    res.status(401).json({ message: "Invalid Microsoft token." });
  }
});

