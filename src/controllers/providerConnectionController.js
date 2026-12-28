import { ProviderConnection } from "../models/ProviderConnection.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { decryptValue, encryptValue } from "../utils/encryption.js";

function serializeConnection(connection) {
  return {
    id: connection._id,
    name: connection.name,
    provider: connection.provider,
    type: connection.type,
    email: connection.email,
    metadata: connection.metadata,
    active: connection.active,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt
  };
}

export const listProviderConnections = asyncHandler(async (req, res) => {
  const connections = await ProviderConnection.find({ user: req.user._id }).sort({ updatedAt: -1 });
  res.json({ items: connections.map(serializeConnection) });
});

export const createProviderConnection = asyncHandler(async (req, res) => {
  const connection = await ProviderConnection.create({
    user: req.user._id,
    name: req.body.name,
    provider: req.body.provider,
    type: req.body.type,
    email: req.body.email,
    metadata: req.body.metadata || {},
    encryptedSecret: req.body.secret ? encryptValue(req.body.secret) : "",
    active: req.body.active ?? true
  });

  res.status(201).json({ item: serializeConnection(connection) });
});

export const updateProviderConnection = asyncHandler(async (req, res) => {
  const connection = await ProviderConnection.findOne({ _id: req.params.id, user: req.user._id });

  if (!connection) {
    return res.status(404).json({ message: "Provider connection not found." });
  }

  connection.name = req.body.name ?? connection.name;
  connection.provider = req.body.provider ?? connection.provider;
  connection.type = req.body.type ?? connection.type;
  connection.email = req.body.email ?? connection.email;
  connection.metadata = req.body.metadata ?? connection.metadata;
  connection.active = req.body.active ?? connection.active;

  if (req.body.secret) {
    connection.encryptedSecret = encryptValue(req.body.secret);
  }

  await connection.save();
  res.json({ item: serializeConnection(connection) });
});

export const deleteProviderConnection = asyncHandler(async (req, res) => {
  await ProviderConnection.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});

export const revealProviderSecret = asyncHandler(async (req, res) => {
  const connection = await ProviderConnection.findOne({ _id: req.params.id, user: req.user._id });

  if (!connection) {
    return res.status(404).json({ message: "Provider connection not found." });
  }

  res.json({ secret: decryptValue(connection.encryptedSecret) });
});

