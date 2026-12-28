import { RecipientList } from "../models/RecipientList.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { prepareRecipients } from "../utils/campaignHelpers.js";

export const listRecipientLists = asyncHandler(async (req, res) => {
  const lists = await RecipientList.find({
    $or: [{ user: req.user._id }, { isPublic: true }]
  }).sort({ updatedAt: -1 });
  res.json({ items: lists });
});

export const createRecipientList = asyncHandler(async (req, res) => {
  const list = await RecipientList.create({
    user: req.user._id,
    name: req.body.name,
    recipients: prepareRecipients(req.body.recipients)
  });

  res.status(201).json({ item: list });
});

export const updateRecipientList = asyncHandler(async (req, res) => {
  const list = await RecipientList.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    {
      name: req.body.name,
      recipients: prepareRecipients(req.body.recipients)
    },
    { new: true }
  );

  if (!list) {
    return res.status(404).json({ message: "Recipient list not found." });
  }

  res.json({ item: list });
});

export const deleteRecipientList = asyncHandler(async (req, res) => {
  await RecipientList.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

