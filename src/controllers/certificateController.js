import { createCanvas, loadImage } from "canvas";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSystemEmail } from "../services/emailService.js";
import nodemailer from "nodemailer";
import { env } from "../config/env.js";

function createTransport() {
  return nodemailer.createTransport({
    host: env.defaultSmtp.host,
    port: env.defaultSmtp.port,
    secure: env.defaultSmtp.secure,
    auth: {
      user: env.defaultSmtp.user,
      pass: env.defaultSmtp.pass
    }
  });
}

export const sendCertificates = asyncHandler(async (req, res) => {
  const { students, config, templateImage } = req.body;

  if (!students || !config || !templateImage) {
    return res.status(400).json({ message: "Students, config, and templateImage are required." });
  }

  // templateImage is expected to be a base64 string
  const image = await loadImage(templateImage);
  const transport = createTransport();

  const results = {
    total: students.length,
    sent: 0,
    failed: 0,
    errors: []
  };

  for (const student of students) {
    try {
      const canvas = createCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d");

      // Draw background
      ctx.drawImage(image, 0, 0);

      // Draw student name
      ctx.font = `${config.fontWeight} ${config.fontSize}px sans-serif`;
      ctx.fillStyle = config.color;
      ctx.textAlign = config.textAlign;
      ctx.fillText(student.name, config.x, config.y);

      const buffer = canvas.toBuffer("image/png");

      // Build email body
      const emailBody = config.body.replace(/{name}/g, student.name);

      await transport.sendMail({
        from: `${env.defaultSmtp.fromName} <${env.defaultSmtp.fromEmail}>`,
        to: student.email,
        replyTo: req.user.email,
        subject: config.subject.replace(/{name}/g, student.name),
        text: emailBody,
        html: `<div style="font-family: sans-serif; white-space: pre-wrap;">${emailBody}</div>`,
        attachments: [
          {
            filename: `Certificate_${student.name.replace(/\s+/g, "_")}.png`,
            content: buffer,
            contentType: "image/png"
          }
        ]
      });

      results.sent++;
    } catch (error) {
      console.error(`Failed to send certificate to ${student.email}:`, error);
      results.failed++;
      results.errors.push({ email: student.email, error: error.message });
    }
  }

  res.json({
    message: `Processed ${results.total} certificates.`,
    results
  });
});
