import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listSuppressions,
  addSuppression,
  bulkAddSuppressions,
  removeSuppression,
  removeSuppressionByEmail,
  checkSuppression
} from "../controllers/suppressionController.js";

export const suppressionRoutes = Router();

suppressionRoutes.use(requireAuth);

suppressionRoutes.get("/", listSuppressions);
suppressionRoutes.post("/", addSuppression);
suppressionRoutes.post("/bulk", bulkAddSuppressions);
suppressionRoutes.get("/check/:email", checkSuppression);
suppressionRoutes.delete("/:id", removeSuppression);
suppressionRoutes.delete("/email/:email", removeSuppressionByEmail);
