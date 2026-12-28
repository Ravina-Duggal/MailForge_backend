import { asyncHandler } from "../utils/asyncHandler.js";
import {
  generateSubjectLines,
  generateEmailBody,
  generateReplySuggestions,
  personalizeEmail,
  predictVariantPerformance
} from "../services/aiService.js";

// POST /api/ai/subjects - Generate subject line variations
export const generateSubjects = asyncHandler(async (req, res) => {
  const { product, audience, tone, count } = req.body;

  if (!product && !audience) {
    return res.status(400).json({ message: "At least product or audience is required." });
  }

  const subjects = await generateSubjectLines({
    product: product || "",
    audience: audience || "",
    tone: tone || "professional",
    count: count || 5
  });

  res.json({ subjects });
});

// POST /api/ai/email-body - Generate email body
export const generateBody = asyncHandler(async (req, res) => {
  const { product, audience, valueProposition, tone, cta, wordCount } = req.body;

  if (!product && !audience) {
    return res.status(400).json({ message: "At least product or audience is required." });
  }

  const body = await generateEmailBody({
    product: product || "",
    audience: audience || "",
    valueProposition: valueProposition || "",
    tone: tone || "professional",
    cta: cta || "book a quick call",
    wordCount: wordCount || 100
  });

  res.json({ body });
});

// POST /api/ai/reply-suggestions - Generate reply suggestions
export const generateReplies = asyncHandler(async (req, res) => {
  const { originalEmail, replyContent, context } = req.body;

  if (!replyContent) {
    return res.status(400).json({ message: "replyContent is required." });
  }

  const suggestions = await generateReplySuggestions({
    originalEmail: originalEmail || "",
    replyContent,
    context: context || ""
  });

  res.json({ suggestions });
});

// POST /api/ai/personalize - Personalize an email for a specific recipient
export const personalizeController = asyncHandler(async (req, res) => {
  const { template, recipientName, recipientCompany, recipientTitle, context } = req.body;

  if (!template) {
    return res.status(400).json({ message: "Email template is required." });
  }

  const personalized = await personalizeEmail({
    template,
    recipientName: recipientName || "",
    recipientCompany: recipientCompany || "",
    recipientTitle: recipientTitle || "",
    context: context || ""
  });

  res.json({ personalized });
});

// POST /api/ai/predict-variants - Generate variations with scores and objection analysis
export const predictVariants = asyncHandler(async (req, res) => {
  const { subject, body, audience } = req.body;

  if (!subject || !body) {
    return res.status(400).json({ message: "Both email subject and body are required." });
  }

  const variants = await predictVariantPerformance({
    subject,
    body,
    audience: audience || ""
  });

  res.json({ variants });
});

