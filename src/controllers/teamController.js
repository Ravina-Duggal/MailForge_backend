import crypto from "crypto";
import { Team } from "../models/Team.js";
import { User } from "../models/User.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSystemEmail } from "../services/emailService.js";
import { env } from "../config/env.js";

function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    + "-" + crypto.randomBytes(3).toString("hex");
}

// GET /api/teams - List teams the user belongs to
export const listTeams = asyncHandler(async (req, res) => {
  const teams = await Team.find({ "members.user": req.user._id })
    .populate("owner", "name email")
    .populate("members.user", "name email");

  res.json({ items: teams });
});

// POST /api/teams - Create a new team
export const createTeam = asyncHandler(async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ message: "Team name is required." });
  }

  const slug = generateSlug(name);

  const team = await Team.create({
    name: name.trim(),
    slug,
    owner: req.user._id,
    members: [{ user: req.user._id, role: "owner", joinedAt: new Date() }]
  });

  // Set as active team if user doesn't have one
  if (!req.user.activeTeam) {
    await User.findByIdAndUpdate(req.user._id, { activeTeam: team._id });
  }

  res.status(201).json({ item: team });
});

// GET /api/teams/:id - Get team details
export const getTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id)
    .populate("owner", "name email")
    .populate("members.user", "name email");

  if (!team) {
    return res.status(404).json({ message: "Team not found." });
  }

  // Verify user is a member
  const isMember = team.members.some((m) => String(m.user._id || m.user) === String(req.user._id));
  if (!isMember) {
    return res.status(403).json({ message: "You are not a member of this team." });
  }

  res.json({ item: team });
});

// PATCH /api/teams/:id - Update team settings (admin+)
export const updateTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  const member = team.members.find((m) => String(m.user) === String(req.user._id));
  if (!member || !["owner", "admin"].includes(member.role)) {
    return res.status(403).json({ message: "Only team owners and admins can update team settings." });
  }

  if (req.body.name) team.name = req.body.name.trim();
  if (req.body.settings) {
    team.settings = { ...team.settings.toObject?.() || team.settings, ...req.body.settings };
  }

  await team.save();
  res.json({ item: team });
});

// POST /api/teams/:id/invite - Invite a member
export const inviteMember = asyncHandler(async (req, res) => {
  const { email, role } = req.body;

  if (!email) return res.status(400).json({ message: "Email is required." });

  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  // Check permission
  const member = team.members.find((m) => String(m.user) === String(req.user._id));
  if (!member || !["owner", "admin"].includes(member.role)) {
    return res.status(403).json({ message: "Only owners and admins can invite members." });
  }

  // Check if already a member
  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    const alreadyMember = team.members.some((m) => String(m.user) === String(existingUser._id));
    if (alreadyMember) {
      return res.status(409).json({ message: "This user is already a team member." });
    }
  }

  // Check for existing pending invite
  const existingInvite = team.invites.find((i) => i.email === email.toLowerCase());
  if (existingInvite) {
    return res.status(409).json({ message: "An invite has already been sent to this email." });
  }

  // Create invite token
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  team.invites.push({
    email: email.toLowerCase(),
    role: role || "member",
    token,
    expiresAt,
    invitedBy: req.user._id
  });

  await team.save();

  // Send invite email
  const inviteUrl = `${env.corsOrigin}/invite/${token}`;

  await sendSystemEmail({
    to: email,
    subject: `You're invited to join ${team.name}`,
    body: `${req.user.name} has invited you to join the team "${team.name}".\n\nAccept here: ${inviteUrl}\n\nThis link expires in 7 days.`,
    html: `
      <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; background: #0f1117; border-radius: 12px; color: #e2e8f0;">
        <h2 style="color: #fff; margin-bottom: 8px;">Team Invitation</h2>
        <p style="color: #94a3b8;"><strong style="color: #fff;">${req.user.name}</strong> has invited you to join <strong style="color: #fff;">${team.name}</strong> as a <strong style="color: #b96b31;">${role || "member"}</strong>.</p>
        <a href="${inviteUrl}" style="display: inline-block; margin: 24px 0; padding: 14px 28px; background: #b96b31; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600;">Accept Invitation</a>
        <p style="font-size: 12px; color: #64748b; margin-top: 16px;">This invitation expires in 7 days.</p>
      </div>
    `
  });

  res.json({ ok: true, message: `Invitation sent to ${email}` });
});

// POST /api/teams/accept-invite - Accept an invite
export const acceptInvite = asyncHandler(async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ message: "Invite token is required." });

  const team = await Team.findOne({
    "invites.token": token,
    "invites.expiresAt": { $gt: new Date() }
  });

  if (!team) {
    return res.status(404).json({ message: "Invitation is invalid or has expired." });
  }

  const invite = team.invites.find((i) => i.token === token);

  // Check if user email matches invite (or allow any authenticated user)
  const alreadyMember = team.members.some((m) => String(m.user) === String(req.user._id));
  if (alreadyMember) {
    // Remove the invite and return
    team.invites = team.invites.filter((i) => i.token !== token);
    await team.save();
    return res.json({ ok: true, message: "You are already a member of this team.", team });
  }

  // Add user as member
  team.members.push({
    user: req.user._id,
    role: invite.role,
    joinedAt: new Date()
  });

  // Remove used invite
  team.invites = team.invites.filter((i) => i.token !== token);
  await team.save();

  // Set as active team
  await User.findByIdAndUpdate(req.user._id, { activeTeam: team._id });

  res.json({ ok: true, message: `You've joined ${team.name} as ${invite.role}`, team });
});

// PATCH /api/teams/:id/members/:userId/role - Update member role
export const updateMemberRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  if (!role || !["admin", "member", "viewer"].includes(role)) {
    return res.status(400).json({ message: "Valid role is required (admin, member, viewer)." });
  }

  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  // Only owner can change roles
  const requester = team.members.find((m) => String(m.user) === String(req.user._id));
  if (!requester || !["owner", "admin"].includes(requester.role)) {
    return res.status(403).json({ message: "Insufficient permissions." });
  }

  const target = team.members.find((m) => String(m.user) === String(req.params.userId));
  if (!target) return res.status(404).json({ message: "Member not found." });

  if (target.role === "owner") {
    return res.status(403).json({ message: "Cannot change owner's role." });
  }

  target.role = role;
  await team.save();

  res.json({ ok: true, message: `Role updated to ${role}` });
});

// DELETE /api/teams/:id/members/:userId - Remove a member
export const removeMember = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  const requester = team.members.find((m) => String(m.user) === String(req.user._id));
  const isSelf = String(req.params.userId) === String(req.user._id);

  // Owner can remove anyone; admins can remove members/viewers; anyone can remove self
  if (!isSelf) {
    if (!requester || !["owner", "admin"].includes(requester.role)) {
      return res.status(403).json({ message: "Insufficient permissions." });
    }
  }

  const target = team.members.find((m) => String(m.user) === String(req.params.userId));
  if (!target) return res.status(404).json({ message: "Member not found." });

  if (target.role === "owner") {
    return res.status(403).json({ message: "Cannot remove the team owner." });
  }

  team.members = team.members.filter((m) => String(m.user) !== String(req.params.userId));
  await team.save();

  // If removed user had this as active team, clear it
  await User.findByIdAndUpdate(req.params.userId, { $unset: { activeTeam: 1 } });

  res.json({ ok: true, message: "Member removed." });
});

// POST /api/teams/:id/switch - Switch active team
export const switchTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  const isMember = team.members.some((m) => String(m.user) === String(req.user._id));
  if (!isMember) return res.status(403).json({ message: "You are not a member of this team." });

  await User.findByIdAndUpdate(req.user._id, { activeTeam: team._id });
  res.json({ ok: true, activeTeam: team._id });
});


// DELETE /api/teams/:id/invites/:inviteId - Revoke a pending invite
export const revokeInvite = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) return res.status(404).json({ message: "Team not found." });

  const requester = team.members.find((m) => String(m.user) === String(req.user._id));
  if (!requester || !["owner", "admin"].includes(requester.role)) {
    return res.status(403).json({ message: "Only owners and admins can revoke invites." });
  }

  const inviteIndex = team.invites.findIndex((i) => String(i._id) === String(req.params.inviteId));
  if (inviteIndex === -1) {
    return res.status(404).json({ message: "Invite not found." });
  }

  team.invites.splice(inviteIndex, 1);
  await team.save();

  res.json({ ok: true, message: "Invite revoked." });
});
