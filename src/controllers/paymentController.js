import Razorpay from "razorpay";
import crypto from "crypto";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Transaction } from "../models/Transaction.js";
import { asyncHandler } from "../utils/asyncHandler.js";

let razorpay;
if (env.razorpay.keyId && env.razorpay.keySecret) {
  razorpay = new Razorpay({
    key_id: env.razorpay.keyId,
    key_secret: env.razorpay.keySecret
  });
}

export const createOrder = asyncHandler(async (req, res) => {
  if (!razorpay) {
    return res.status(500).json({ message: "Razorpay is not configured on the server." });
  }

  const { amount, planName } = req.body;

  if (!amount || !planName) {
    return res.status(400).json({ message: "Amount and plan name are required" });
  }

  const options = {
    amount: Math.round(amount * 100), // Ensure it's an integer
    currency: "INR",
    receipt: `receipt_${Date.now()}`
  };

  const order = await razorpay.orders.create(options);

  res.status(200).json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency
  });
});

export const verifyPayment = asyncHandler(async (req, res) => {
  if (!razorpay) {
    return res.status(500).json({ message: "Razorpay is not configured on the server." });
  }

  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    planName
  } = req.body;

  const body = razorpay_order_id + "|" + razorpay_payment_id;

  const expectedSignature = crypto
    .createHmac("sha256", env.razorpay.keySecret)
    .update(body.toString())
    .digest("hex");

  const isAuthentic = expectedSignature === razorpay_signature;

  if (!isAuthentic) {
    return res.status(400).json({ message: "Invalid payment signature" });
  }

  // Calculate expiry date (30 days from now)
  const expiryDate = new Date();
  expiryDate.setDate(expiryDate.getDate() + 30);

  // Update user subscription
  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    {
      "subscription.plan": planName,
      "subscription.expiryDate": expiryDate,
      "subscription.razorpayOrderId": razorpay_order_id,
      "subscription.razorpayPaymentId": razorpay_payment_id
    },
    { new: true } // Return the updated document
  ).select("_id name email subscription emailsSent");

  // Record transaction history
  const order = await razorpay.orders.fetch(razorpay_order_id);
  await Transaction.create({
    userId: req.user._id,
    amount: order.amount / 100,
    currency: order.currency,
    planName,
    razorpayOrderId: razorpay_order_id,
    razorpayPaymentId: razorpay_payment_id,
    expiryDate,
    status: "captured"
  });

  res.status(200).json({ 
    message: "Payment verified successfully",
    user: updatedUser
  });
});

export const getPaymentHistory = asyncHandler(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json({ transactions });
});
