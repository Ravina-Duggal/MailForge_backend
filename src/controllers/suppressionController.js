import { Suppression } from "../models/Suppression.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// GET /api/suppressions
export const listSuppressions = asyncHandler(async (req, res) => {
  const { reason, page = 1, limit = 50 } = req.query;
  const query = { user: req.user._id };

  if (reason) {
    query.reason = reason;
  }

  const skip = (Number(page) - 1) * Number(limit);
  const [items, total] = await Promise.all([
    Suppression.find(query).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)),
    Suppression.countDocuments(query)
  ]);

  res.json({
    items,
    total,
    page: Number(page),
    pages: Math.ceil(total / Number(limit))
  });
});

// POST /api/suppressions
export const addSuppression = asyncHandler(async (req, res) => {
  const { email, reason } = req.body;

  if (!email) {
    return res.status(400).json({ message: "Email is required." });
  }

  const suppression = await Suppression.findOneAndUpdate(
    { user: req.user._id, email: email.trim().toLowerCase() },
    {
      user: req.user._id,
      email: email.trim().toLowerCase(),
      reason: reason || "manual",
      source: "manual"
    },
    { upsert: true, new: true }
  );

  res.status(201).json({ item: suppression });
});

// POST /api/suppressions/bulk
export const bulkAddSuppressions = asyncHandler(async (req, res) => {
  const { emails, reason } = req.body;

  if (!Array.isArray(emails) || emails.length === 0) {
    return res.status(400).json({ message: "Emails array is required." });
  }

  const ops = emails.map((email) => ({
    updateOne: {
      filter: { user: req.user._id, email: email.trim().toLowerCase() },
      update: {
        $setOnInsert: {
          user: req.user._id,
          email: email.trim().toLowerCase(),
          reason: reason || "manual",
          source: "import"
        }
      },
      upsert: true
    }
  }));

  const result = await Suppression.bulkWrite(ops);

  res.json({
    message: `Processed ${emails.length} emails.`,
    inserted: result.upsertedCount,
    existing: emails.length - result.upsertedCount
  });
});

// DELETE /api/suppressions/:id
export const removeSuppression = asyncHandler(async (req, res) => {
  await Suppression.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

// DELETE /api/suppressions/email/:email
export const removeSuppressionByEmail = asyncHandler(async (req, res) => {
  await Suppression.findOneAndDelete({
    user: req.user._id,
    email: req.params.email.toLowerCase()
  });
  res.status(204).send();
});

// GET /api/suppressions/check/:email
export const checkSuppression = asyncHandler(async (req, res) => {
  const suppression = await Suppression.findOne({
    user: req.user._id,
    email: req.params.email.toLowerCase()
  });

  res.json({ suppressed: !!suppression, item: suppression || null });
});
