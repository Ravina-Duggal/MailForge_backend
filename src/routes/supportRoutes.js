import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/adminAuth.js";
import {
  listMyTickets,
  createTicket,
  replyToTicket,
  listAllTickets,
  getTicketDetail,
  adminReplyToTicket,
  updateTicketStatus,
  submitPublicContact,
  adminListPublicContacts,
  adminDeletePublicContact
} from "../controllers/supportController.js";

export const supportRoutes = Router();

// Public routes
supportRoutes.post("/public-contact", submitPublicContact);

// User routes
supportRoutes.use(requireAuth);
supportRoutes.get("/tickets", listMyTickets);
supportRoutes.post("/tickets", createTicket);
supportRoutes.post("/tickets/:id/reply", replyToTicket);

// Admin routes
supportRoutes.get("/admin/tickets", requireAdmin, listAllTickets);
supportRoutes.get("/admin/tickets/:id", requireAdmin, getTicketDetail);
supportRoutes.post("/admin/tickets/:id/reply", requireAdmin, adminReplyToTicket);
supportRoutes.post("/admin/tickets/:id/status", requireAdmin, updateTicketStatus);

// Admin public contacts
supportRoutes.get("/admin/contacts", requireAdmin, adminListPublicContacts);
supportRoutes.delete("/admin/contacts/:id", requireAdmin, adminDeletePublicContact);
