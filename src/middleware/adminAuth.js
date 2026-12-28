import { asyncHandler } from "../utils/asyncHandler.js";

/**
 * Middleware that checks if the authenticated user is an admin
 */
export const requireAdmin = asyncHandler(async (req, res, next) => {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ message: "Access denied. Admin privileges required." });
  }
  next();
});
