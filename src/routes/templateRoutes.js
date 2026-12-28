import { Router } from "express";

import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  updateTemplate
} from "../controllers/templateController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);
router.get("/", listTemplates);
router.post("/", createTemplate);
router.put("/:id", updateTemplate);
router.delete("/:id", deleteTemplate);

export const templateRoutes = router;

