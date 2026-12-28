import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  email: z.string().email("Valid email is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128)
});

export const loginSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(1, "Password is required")
});

export const googleLoginSchema = z.object({
  credential: z.string().min(1, "Google credential is required")
});

export const forgotPasswordSchema = z.object({
  email: z.string().email("Valid email is required")
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128)
});
