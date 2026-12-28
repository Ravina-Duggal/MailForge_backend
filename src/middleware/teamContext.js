import { Team } from "../models/Team.js";

/**
 * Team Context Middleware
 * 
 * Injects the user's active team into the request.
 * If user has an activeTeam, all data queries should scope to that team.
 * If no team, falls back to user-level isolation (backward compatible).
 * 
 * Sets: req.teamId, req.teamRole
 */
export async function injectTeamContext(req, res, next) {
  if (!req.user) return next();

  if (req.user.activeTeam) {
    const team = await Team.findById(req.user.activeTeam);

    if (team) {
      const member = team.members.find((m) => String(m.user) === String(req.user._id));

      if (member) {
        req.teamId = team._id;
        req.teamRole = member.role;
        req.team = team;
      }
    }
  }

  next();
}

/**
 * Permission check middleware factory.
 * Use after requireAuth and injectTeamContext.
 * 
 * Usage:
 *   router.post("/", requireRole("admin", "owner"), createResource);
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    // If no team context, allow (personal workspace)
    if (!req.teamId) return next();

    if (!req.teamRole || !allowedRoles.includes(req.teamRole)) {
      return res.status(403).json({
        message: `This action requires one of these roles: ${allowedRoles.join(", ")}`
      });
    }

    next();
  };
}

/**
 * View-only check — blocks viewers from write operations
 */
export function blockViewers(req, res, next) {
  if (req.teamRole === "viewer") {
    return res.status(403).json({
      message: "Viewers cannot perform this action. Ask a team admin to upgrade your role."
    });
  }
  next();
}

/**
 * Get the effective user/team scope for database queries.
 * Returns an object to be spread into find queries.
 * 
 * This maintains backward compatibility:
 * - If user has a team: scope to team owner (shared workspace)
 * - If no team: scope to user's own ID
 */
export function getQueryScope(req) {
  // For team context, use team owner as the "user" for shared data
  // This means all team members see the same campaigns, templates, etc.
  if (req.teamId && req.team) {
    return { user: req.team.owner };
  }
  return { user: req.user._id };
}
