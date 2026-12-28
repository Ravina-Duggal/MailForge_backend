import { verifyToken } from "../utils/jwt.js";
import { User } from "../models/User.js";

export async function requireAuth(req, res, next) {
  const authorizationHeader = req.headers.authorization || "";
  let token = authorizationHeader.startsWith("Bearer ")
    ? authorizationHeader.slice(7)
    : "";

  // Allow authenticating via query parameter (useful for standard browser file downloads)
  if (!token && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ message: "Authentication required." });
  }

  try {
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId).select("_id name email subscription emailsSent activeTeam isAdmin isSuspended lastLoginAt");

    if (!user) {
      return res.status(401).json({ message: "User account was not found." });
    }

    if (user.isSuspended) {
      return res.status(403).json({ message: "Your account has been suspended. Please contact support." });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
}

