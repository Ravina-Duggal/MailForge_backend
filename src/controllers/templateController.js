import { Template } from "../models/Template.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ensureDefaultTemplateForUser } from "../services/seedService.js";

export const listTemplates = asyncHandler(async (req, res) => {
  await ensureDefaultTemplateForUser(req.user._id);
  const templates = await Template.find({ user: req.user._id }).sort({ updatedAt: -1 });
  res.json({ items: templates });
});

export const createTemplate = asyncHandler(async (req, res) => {
  const template = await Template.create({
    user: req.user._id,
    ...req.body
  });

  res.status(201).json({ item: template });
});

export const updateTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    req.body,
    { new: true }
  );

  if (!template) {
    return res.status(404).json({ message: "Template not found." });
  }

  res.json({ item: template });
});

export const deleteTemplate = asyncHandler(async (req, res) => {
  await Template.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

