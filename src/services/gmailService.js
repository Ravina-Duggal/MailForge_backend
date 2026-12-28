import { env } from "../config/env.js";
import { decryptValue, encryptValue } from "../utils/encryption.js";
import { SenderEmail } from "../models/SenderEmail.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

/**
 * Generate the Google OAuth consent URL for gmail.send scope
 */
export function getGmailAuthUrl(senderEmailId, userId) {
  const state = Buffer.from(JSON.stringify({ senderEmailId, userId })).toString("base64");

  const params = new URLSearchParams({
    client_id: env.googleGmail.clientId,
    redirect_uri: env.googleGmail.redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.send",
    access_type: "offline",
    prompt: "consent",
    state
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/**
 * Exchange authorization code for tokens and store them
 */
export async function handleGmailCallback(code, state) {
  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.googleGmail.clientId,
      client_secret: env.googleGmail.clientSecret,
      redirect_uri: env.googleGmail.redirectUri,
      grant_type: "authorization_code"
    })
  });

  const tokens = await tokenResponse.json();

  if (tokens.error) {
    throw new Error(`Google OAuth error: ${tokens.error_description || tokens.error}`);
  }

  const { senderEmailId, userId } = JSON.parse(Buffer.from(state, "base64").toString());

  const senderEmail = await SenderEmail.findOne({ _id: senderEmailId, user: userId });

  if (!senderEmail) {
    throw new Error("Sender email not found.");
  }

  // Store tokens encrypted
  senderEmail.oauth = {
    provider: "google",
    accessToken: encryptValue(tokens.access_token),
    refreshToken: encryptValue(tokens.refresh_token),
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000)
  };
  senderEmail.smtpConfigured = true;
  senderEmail.sendMethod = "gmail_api";

  await senderEmail.save();

  return senderEmail;
}

/**
 * Get a fresh access token (refreshes if expired)
 */
async function getFreshAccessToken(senderEmail) {
  const now = new Date();
  const expiresAt = senderEmail.oauth.expiresAt;

  // If token still valid, return it
  if (expiresAt && now < new Date(expiresAt.getTime() - 60000)) {
    return decryptValue(senderEmail.oauth.accessToken);
  }

  // Refresh the token
  const refreshToken = decryptValue(senderEmail.oauth.refreshToken);

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.googleGmail.clientId,
      client_secret: env.googleGmail.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });

  const data = await response.json();

  if (data.error) {
    throw new Error(`Token refresh failed: ${data.error_description || data.error}`);
  }

  // Update stored tokens
  senderEmail.oauth.accessToken = encryptValue(data.access_token);
  senderEmail.oauth.expiresAt = new Date(Date.now() + data.expires_in * 1000);
  await senderEmail.save();

  return data.access_token;
}

/**
 * Send an email via Gmail API
 */
export async function sendViaGmailApi({ senderEmail, fromName, fromEmail, to, subject, textBody, htmlBody, attachments = [], headers = {} }) {
  const accessToken = await getFreshAccessToken(senderEmail);

  // Build MIME message
  const boundary = "boundary_" + Date.now().toString(16);
  const fromHeader = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  let mimeMessage = "";
  mimeMessage += `From: ${fromHeader}\r\n`;
  mimeMessage += `To: ${to}\r\n`;
  mimeMessage += `Subject: ${subject}\r\n`;

  // Add custom headers (List-Unsubscribe etc.)
  for (const [key, value] of Object.entries(headers)) {
    if (value) mimeMessage += `${key}: ${value}\r\n`;
  }

  if (attachments.length > 0) {
    mimeMessage += `MIME-Version: 1.0\r\n`;
    mimeMessage += `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`;
    mimeMessage += `--${boundary}\r\n`;
    mimeMessage += `Content-Type: multipart/alternative; boundary="alt_${boundary}"\r\n\r\n`;

    mimeMessage += `--alt_${boundary}\r\n`;
    mimeMessage += `Content-Type: text/plain; charset="UTF-8"\r\n\r\n`;
    mimeMessage += `${textBody}\r\n\r\n`;

    mimeMessage += `--alt_${boundary}\r\n`;
    mimeMessage += `Content-Type: text/html; charset="UTF-8"\r\n\r\n`;
    mimeMessage += `${htmlBody}\r\n\r\n`;
    mimeMessage += `--alt_${boundary}--\r\n`;

    for (const att of attachments) {
      mimeMessage += `--${boundary}\r\n`;
      mimeMessage += `Content-Type: ${att.contentType || "application/octet-stream"}; name="${att.filename}"\r\n`;
      mimeMessage += `Content-Disposition: attachment; filename="${att.filename}"\r\n`;
      mimeMessage += `Content-Transfer-Encoding: base64\r\n\r\n`;
      mimeMessage += `${att.content.toString("base64")}\r\n`;
    }
    mimeMessage += `--${boundary}--`;
  } else {
    mimeMessage += `MIME-Version: 1.0\r\n`;
    mimeMessage += `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;

    mimeMessage += `--${boundary}\r\n`;
    mimeMessage += `Content-Type: text/plain; charset="UTF-8"\r\n\r\n`;
    mimeMessage += `${textBody}\r\n\r\n`;

    mimeMessage += `--${boundary}\r\n`;
    mimeMessage += `Content-Type: text/html; charset="UTF-8"\r\n\r\n`;
    mimeMessage += `${htmlBody}\r\n\r\n`;
    mimeMessage += `--${boundary}--`;
  }

  // Encode to base64url
  const encodedMessage = Buffer.from(mimeMessage)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const response = await fetch(GMAIL_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ raw: encodedMessage })
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Gmail API error: ${error.error?.message || response.statusText}`);
  }
}
