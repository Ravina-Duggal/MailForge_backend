import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listTeams,
  createTeam,
  getTeam,
  updateTeam,
  inviteMember,
  acceptInvite,
  updateMemberRole,
  removeMember,
  switchTeam,
  revokeInvite
} from "../controllers/teamController.js";

export const teamRoutes = Router();

teamRoutes.use(requireAuth);

teamRoutes.get("/", listTeams);
teamRoutes.post("/", createTeam);
teamRoutes.post("/accept-invite", acceptInvite);
teamRoutes.get("/:id", getTeam);
teamRoutes.patch("/:id", updateTeam);
teamRoutes.post("/:id/invite", inviteMember);
teamRoutes.post("/:id/switch", switchTeam);
teamRoutes.delete("/:id/invites/:inviteId", revokeInvite);
teamRoutes.patch("/:id/members/:userId/role", updateMemberRole);
teamRoutes.delete("/:id/members/:userId", removeMember);
