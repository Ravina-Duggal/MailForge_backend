import mongoose from "mongoose";
const { ObjectId } = mongoose.Types;
import { SupportTicket } from "../models/SupportTicket.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// === USER ENDPOINTS ===

/**
 * GET /api/support/tickets — list user's tickets
 */
export const listMyTickets = asyncHandler(async (req, res) => {
  const tickets = await SupportTicket.find({ user: req.user._id })
    .sort({ createdAt: -1 });
  res.json({ tickets });
});

/**
 * POST /api/support/tickets — create a new ticket
 */
export const createTicket = asyncHandler(async (req, res) => {
  const { subject, message, priority } = req.body;

  if (!subject || !message) {
    return res.status(400).json({ message: "Subject and message are required." });
  }

  const ticket = await SupportTicket.create({
    user: req.user._id,
    subject: subject.trim(),
    message: message.trim(),
    priority: priority || "medium"
  });

  res.status(201).json({ ticket, message: "Support ticket created. We'll get back to you soon." });
});

/**
 * POST /api/support/tickets/:id/reply — user replies to ticket
 */
export const replyToTicket = asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findOne({ _id: req.params.id, user: req.user._id });

  if (!ticket) return res.status(404).json({ message: "Ticket not found." });

  const { message } = req.body;
  if (!message) return res.status(400).json({ message: "Message required." });

  ticket.replies.push({ message: message.trim(), isAdmin: false });
  if (ticket.status === "resolved") ticket.status = "open"; // Reopen if user replies
  await ticket.save();

  res.json({ ticket });
});

// === ADMIN ENDPOINTS ===

/**
 * GET /api/admin/tickets — list all tickets
 */
export const listAllTickets = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const query = status ? { status } : {};

  const tickets = await SupportTicket.find(query)
    .populate("user", "name email")
    .sort({ createdAt: -1 });

  res.json({ tickets });
});

/**
 * GET /api/admin/tickets/:id — get ticket detail
 */
export const getTicketDetail = asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id)
    .populate("user", "name email");

  if (!ticket) return res.status(404).json({ message: "Ticket not found." });

  res.json({ ticket });
});

/**
 * POST /api/admin/tickets/:id/reply — admin replies
 */
export const adminReplyToTicket = asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);

  if (!ticket) return res.status(404).json({ message: "Ticket not found." });

  const { message, status } = req.body;
  if (!message) return res.status(400).json({ message: "Message required." });

  ticket.replies.push({ message: message.trim(), isAdmin: true });
  if (status) {
    ticket.status = status;
    if (status === "resolved") ticket.resolvedAt = new Date();
  } else {
    ticket.status = "in_progress";
  }
  await ticket.save();

  res.json({ ticket });
});

/**
 * PATCH /api/admin/tickets/:id — update ticket status
 */
export const updateTicketStatus = asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ message: "Ticket not found." });

  const { status } = req.body;
  if (status) {
    ticket.status = status;
    if (status === "resolved") ticket.resolvedAt = new Date();
  }
  await ticket.save();

  res.json({ ticket });
});

/**
 * POST /api/support/public-contact — guest contact submission
 */
export const submitPublicContact = asyncHandler(async (req, res) => {
  const { name, email, subject, message } = req.body;

  if (!name || !email || !subject || !message) {
    return res.status(400).json({ message: "All fields are required." });
  }

  await mongoose.connection.db.collection("public_contacts").insertOne({
    name: name.trim(),
    email: email.trim().toLowerCase(),
    subject: subject.trim(),
    message: message.trim(),
    createdAt: new Date()
  });

  res.status(201).json({ message: "Your message has been sent successfully." });
});

/**
 * GET /api/support/admin/contacts — list all public contact submissions
 */
export const adminListPublicContacts = asyncHandler(async (req, res) => {
  const { search = "", page = 1, limit = 50 } = req.query;
  const col = mongoose.connection.db.collection("public_contacts");

  const filter = search
    ? {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
          { subject: { $regex: search, $options: "i" } },
          { message: { $regex: search, $options: "i" } }
        ]
      }
    : {};

  const total = await col.countDocuments(filter);
  const contacts = await col
    .find(filter)
    .sort({ createdAt: -1 })
    .skip((Number(page) - 1) * Number(limit))
    .limit(Number(limit))
    .toArray();

  res.json({ contacts, total, page: Number(page), limit: Number(limit) });
});

/**
 * DELETE /api/support/admin/contacts/:id — delete a public contact submission
 */
export const adminDeletePublicContact = asyncHandler(async (req, res) => {
  const col = mongoose.connection.db.collection("public_contacts");

  let oid;
  try {
    oid = new ObjectId(req.params.id);
  } catch {
    return res.status(400).json({ message: "Invalid contact ID." });
  }

  const result = await col.deleteOne({ _id: oid });
  if (result.deletedCount === 0) {
    return res.status(404).json({ message: "Contact not found." });
  }

  res.json({ message: "Contact deleted." });
});
