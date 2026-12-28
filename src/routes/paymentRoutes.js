import express from "express";
import { createOrder, verifyPayment, getPaymentHistory } from "../controllers/paymentController.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

router.post("/create-order", requireAuth, createOrder);
router.post("/verify-payment", requireAuth, verifyPayment);
router.get("/history", requireAuth, getPaymentHistory);

export const paymentRoutes = router;
