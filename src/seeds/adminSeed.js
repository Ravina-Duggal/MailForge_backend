import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";

dotenv.config();

const ADMIN_EMAIL = "admin@gmail.com";
const ADMIN_PASSWORD = "Admin@#1998";
const ADMIN_NAME = "Admin";

async function seedAdmin() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected to MongoDB");

    const { User } = await import("../models/User.js");

    const existing = await User.findOne({ email: ADMIN_EMAIL });

    if (existing) {
      // Update existing user to admin
      existing.isAdmin = true;
      existing.passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
      await existing.save();
      console.log(`✓ Updated existing user ${ADMIN_EMAIL} as admin`);
    } else {
      // Create new admin user
      await User.create({
        name: ADMIN_NAME,
        email: ADMIN_EMAIL,
        passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10),
        isAdmin: true,
        subscription: { 
          plan: "enterprise",
          expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 year
        }
      });
      console.log(`✓ Created admin user: ${ADMIN_EMAIL}`);
    }

    console.log(`\n  Email: ${ADMIN_EMAIL}`);
    console.log(`  Password: ${ADMIN_PASSWORD}`);
    console.log(`  Role: Admin\n`);

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error("Seed failed:", err.message);
    process.exit(1);
  }
}

seedAdmin();
