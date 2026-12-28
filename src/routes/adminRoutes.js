import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/adminAuth.js";
import {
  getOverview,
  listUsers,
  getUserDetail,
  updateUser,
  deleteUser,
  getRevenue,
  listAllCampaigns,
  adminPauseCampaign,
  adminStopCampaign,
  getSystemHealth
} from "../controllers/adminController.js";

export const adminRoutes = Router();

adminRoutes.use(requireAuth);
adminRoutes.use(requireAdmin);

adminRoutes.get("/overview", getOverview);
adminRoutes.get("/users", listUsers);
adminRoutes.get("/users/:id", getUserDetail);
adminRoutes.patch("/users/:id", updateUser);
adminRoutes.delete("/users/:id", deleteUser);
adminRoutes.get("/revenue", getRevenue);
adminRoutes.get("/campaigns", listAllCampaigns);
adminRoutes.post("/campaigns/:id/pause", adminPauseCampaign);
adminRoutes.post("/campaigns/:id/stop", adminStopCampaign);
adminRoutes.get("/system-health", getSystemHealth);
