import { Router } from "express";

import {
  createRecipientList,
  deleteRecipientList,
  listRecipientLists,
  updateRecipientList
} from "../controllers/recipientListController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);
router.get("/", listRecipientLists);
router.post("/", createRecipientList);
router.put("/:id", updateRecipientList);
router.delete("/:id", deleteRecipientList);

export const recipientListRoutes = router;

