import fs from "fs";
import nodemailer from "nodemailer";

import { env } from "../config/env.js";
import { decryptValue } from "../utils/encryption.js";
import { buildPreviewHtml } from "../utils/campaignHelpers.js";
import { Domain } from "../models/Domain.js";
import { sendViaGmailApi } from "./gmailService.js";
import {
  rewriteLinksForTracking,
  addUnsubscribeElements,
  getUnsubscribeHeaders
} from "./trackingService.js";

function createTransport(senderConfig) {
  return nodemailer.createTransport({
    host: senderConfig.host,
    port: senderConfig.port,
    secure: senderConfig.secure,
    auth: {
      user: senderConfig.username,
      pass: senderConfig.password
    }
  });
}

export function resolveSenderProfile({
  smtpProfile,
  oneTimeSender,
  providerConnection,
  verifiedSender,
  senderEmail
}) {
  // Verified Email mode — uses SMTP credentials stored on the SenderEmail document
  if (senderEmail && senderEmail.smtpConfigured && senderEmail.smtp) {
    return {
      label: "Verified Email",
      fromName: verifiedSender?.fromName || senderEmail.fromName || "",
      fromEmail: verifiedSender?.fromEmail || senderEmail.email,
      host: senderEmail.smtp.host,
      port: senderEmail.smtp.port,
      secure: senderEmail.smtp.secure,
      username: senderEmail.smtp.username,
      password: decryptValue(senderEmail.smtp.encryptedPassword)
    };
  }

  if (smtpProfile) {
    const profile = {
      label: smtpProfile.name,
      fromName: smtpProfile.fromName,
      fromEmail: smtpProfile.fromEmail,
      host: smtpProfile.host,
      port: smtpProfile.port,
      secure: smtpProfile.secure,
      username: smtpProfile.username,
      password: decryptValue(smtpProfile.encryptedPassword)
    };

    // If verifiedSender is present, override the "from" address
    if (verifiedSender) {
      profile.fromName = verifiedSender.fromName || profile.fromName;
      profile.fromEmail = verifiedSender.fromEmail || profile.fromEmail;
    }

    return profile;
  }

  if (oneTimeSender) {
    return {
      label: "One-time SMTP",
      fromName: oneTimeSender.fromName,
      fromEmail: oneTimeSender.fromEmail,
      host: oneTimeSender.host,
      port: oneTimeSender.port,
      secure: oneTimeSender.secure,
      username: oneTimeSender.username,
      password: decryptValue(oneTimeSender.encryptedPassword)
    };
  }

  if (providerConnection) {
    if (providerConnection.type !== "smtp") {
      throw new Error(
        `${providerConnection.provider} OAuth sending needs provider credentials and token wiring before it can send live mail.`
      );
    }

    return {
      label: providerConnection.name,
      fromName: providerConnection.metadata?.fromName,
      fromEmail: providerConnection.email,
      host: providerConnection.metadata?.host,
      port: Number(providerConnection.metadata?.port || 587),
      secure: Boolean(providerConnection.metadata?.secure),
      username: providerConnection.metadata?.username || providerConnection.email,
      password: decryptValue(providerConnection.encryptedSecret)
    };
  }

  throw new Error("No sender profile was configured for this campaign. Please add an SMTP profile in Resources tab.");
}

export async function sendCampaignEmail({
  senderProfile,
  campaign,
  recipient,
  resume,
  senderEmail
}) {
  const preview = buildPreviewHtml(
    campaign.subjectTemplate,
    campaign.bodyTemplate,
    recipient,
    `${env.trackingBaseUrl}/api/campaigns/${campaign._id}/track/open/${recipient._id}`
  );

  // Apply click tracking to all links in HTML
  let trackedHtml = rewriteLinksForTracking(
    preview.html,
    String(campaign._id),
    String(recipient._id)
  );

  // Add unsubscribe footer to HTML
  trackedHtml = addUnsubscribeElements(
    trackedHtml,
    String(campaign._id),
    String(recipient._id)
  );

  // Get unsubscribe headers
  const unsubHeaders = getUnsubscribeHeaders(
    String(campaign._id),
    String(recipient._id)
  );

  // If sender uses Gmail API (OAuth), send via Gmail API instead of SMTP
  if (senderEmail && senderEmail.sendMethod === "gmail_api" && senderEmail.oauth?.refreshToken) {
    const attachmentBuffers = [];

    if (resume) {
      attachmentBuffers.push({
        filename: resume.fileName,
        content: fs.readFileSync(resume.storagePath),
        contentType: resume.mimeType
      });
    }

    for (const file of (campaign.attachments || [])) {
      attachmentBuffers.push({
        filename: file.fileName,
        content: fs.readFileSync(file.storagePath),
        contentType: file.mimeType
      });
    }

    await sendViaGmailApi({
      senderEmail,
      fromName: senderProfile.fromName,
      fromEmail: senderProfile.fromEmail,
      to: recipient.email,
      subject: preview.subject,
      textBody: preview.body,
      htmlBody: trackedHtml,
      attachments: attachmentBuffers,
      headers: unsubHeaders
    });

    return preview;
  }

  // Standard SMTP sending
  const transport = createTransport(senderProfile);
  const fromLabel = senderProfile.fromName
    ? `${senderProfile.fromName} <${senderProfile.fromEmail}>`
    : senderProfile.fromEmail;

  const mailOptions = {
    from: fromLabel,
    to: recipient.email,
    replyTo: senderProfile.replyTo,
    subject: preview.subject,
    text: preview.body,
    html: trackedHtml,
    headers: unsubHeaders,
    attachments: [
      ...(resume
        ? [
            {
              filename: resume.fileName,
              content: fs.createReadStream(resume.storagePath),
              contentType: resume.mimeType
            }
          ]
        : []),
      ...(campaign.attachments || []).map((file) => ({
        filename: file.fileName,
        content: fs.createReadStream(file.storagePath),
        contentType: file.mimeType
      }))
    ]
  };

  // Add DKIM signature if the sending domain is verified
  if (senderProfile.fromEmail) {
    const domainName = senderProfile.fromEmail.split("@")[1];
    if (domainName) {
      const domainDoc = await Domain.findOne({ 
        user: campaign.user,
        domain: domainName.toLowerCase(), 
        status: "verified" 
      });

      if (domainDoc && domainDoc.dkimPrivateKey) {
        mailOptions.dkim = {
          domainName: domainDoc.domain,
          keySelector: domainDoc.dkimSelector,
          privateKey: decryptValue(domainDoc.dkimPrivateKey)
        };
      }
    }
  }

  await transport.sendMail(mailOptions);

  return preview;
}

export async function sendSystemEmail({ to, subject, body, html }) {
  const transport = createTransport({
    host: env.defaultSmtp.host,
    port: env.defaultSmtp.port,
    secure: env.defaultSmtp.secure,
    username: env.defaultSmtp.user,
    password: env.defaultSmtp.pass
  });

  await transport.sendMail({
    from: `${env.defaultSmtp.fromName} <${env.defaultSmtp.fromEmail}>`,
    to,
    subject,
    text: body,
    html: html || body
  });
}

