import express from "express";
import { sendCertificates } from "../controllers/certificateController.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

router.post("/send", requireAuth, sendCertificates);

export const certificateRoutes = router;
