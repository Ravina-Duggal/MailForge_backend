import { SmtpProfile } from "../models/SmtpProfile.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { decryptValue, encryptValue } from "../utils/encryption.js";

function serializeProfile(profile) {
  return {
    id: profile._id,
    name: profile.name,
    fromName: profile.fromName,
    fromEmail: profile.fromEmail,
    host: profile.host,
    port: profile.port,
    secure: profile.secure,
    username: profile.username,
    isDefault: profile.isDefault,
    isVerified: profile.isVerified || false,
    lastVerifiedAt: profile.lastVerifiedAt,
    dailyLimit: profile.dailyLimit || 0,
    hourlyLimit: profile.hourlyLimit || 0,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt
  };
}

export const listSmtpProfiles = asyncHandler(async (req, res) => {
  const profiles = await SmtpProfile.find({ user: req.user._id }).sort({ updatedAt: -1 });
  res.json({ items: profiles.map(serializeProfile) });
});

export const createSmtpProfile = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.create({
    user: req.user._id,
    ...req.body,
    encryptedPassword: encryptValue(req.body.password)
  });

  res.status(201).json({ item: serializeProfile(profile) });
});

export const updateSmtpProfile = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.findOne({ _id: req.params.id, user: req.user._id });

  if (!profile) {
    return res.status(404).json({ message: "SMTP profile not found." });
  }

  Object.assign(profile, req.body);

  if (req.body.password) {
    profile.encryptedPassword = encryptValue(req.body.password);
  }

  await profile.save();
  res.json({ item: serializeProfile(profile) });
});

export const deleteSmtpProfile = asyncHandler(async (req, res) => {
  await SmtpProfile.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

export const revealSmtpProfilePassword = asyncHandler(async (req, res) => {
  const profile = await SmtpProfile.findOne({ _id: req.params.id, user: req.user._id });

  if (!profile) {
    return res.status(404).json({ message: "SMTP profile not found." });
  }

  res.json({ password: decryptValue(profile.encryptedPassword) });
});

