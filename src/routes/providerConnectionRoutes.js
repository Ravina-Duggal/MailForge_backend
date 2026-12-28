import { Router } from "express";

import {
  createProviderConnection,
  deleteProviderConnection,
  listProviderConnections,
  revealProviderSecret,
  updateProviderConnection
} from "../controllers/providerConnectionController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);
router.get("/", listProviderConnections);
router.post("/", createProviderConnection);
router.get("/:id/reveal-secret", revealProviderSecret);
router.put("/:id", updateProviderConnection);
router.delete("/:id", deleteProviderConnection);

export const providerConnectionRoutes = router;

