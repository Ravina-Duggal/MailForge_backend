import dns from "dns/promises";
import { Suppression } from "../models/Suppression.js";

/**
 * Validate email format (RFC 5322 simplified)
 */
export function validateEmailFormat(email) {
  if (!email || typeof email !== "string") {
    return { valid: false, reason: "Empty email" };
  }

  const trimmed = email.trim().toLowerCase();
  const regex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

  if (!regex.test(trimmed)) {
    return { valid: false, reason: "Invalid email format" };
  }

  const domain = trimmed.split("@")[1];
  if (!domain || domain.length < 3 || !domain.includes(".")) {
    return { valid: false, reason: "Invalid domain" };
  }

  return { valid: true, email: trimmed };
}

/**
 * Check if domain has MX records (can receive email)
 */
export async function checkMxRecord(domain) {
  try {
    const records = await dns.resolveMx(domain);
    return { hasMx: records && records.length > 0, records };
  } catch (err) {
    if (err.code === "ENODATA" || err.code === "ENOTFOUND") {
      return { hasMx: false, records: [] };
    }
    // Timeout or network error — treat as risky but don't block
    return { hasMx: null, records: [], error: err.message };
  }
}

/**
 * Validate a batch of recipients
 * Returns categorized results: valid, invalid, risky, suppressed
 */
export async function validateRecipients(recipients, userId) {
  const valid = [];
  const invalid = [];
  const risky = [];
  const suppressed = [];

  // Get suppression list for user
  const suppressionList = await Suppression.find({ user: userId }).select("email").lean();
  const suppressedEmails = new Set(suppressionList.map(s => s.email.toLowerCase()));

  // Group by domain for batch MX check
  const domainMap = new Map();

  for (const recipient of recipients) {
    const email = (recipient.email || "").trim().toLowerCase();

    // Check suppression first
    if (suppressedEmails.has(email)) {
      suppressed.push({ ...recipient, email, validationStatus: "suppressed", reason: "In suppression list" });
      continue;
    }

    // Format check
    const formatResult = validateEmailFormat(email);
    if (!formatResult.valid) {
      invalid.push({ ...recipient, email, validationStatus: "invalid", reason: formatResult.reason });
      continue;
    }

    const domain = email.split("@")[1];
    if (!domainMap.has(domain)) {
      domainMap.set(domain, []);
    }
    domainMap.set(domain, [...domainMap.get(domain), { ...recipient, email }]);
  }

  // Batch MX check per domain (with concurrency limit)
  const domains = [...domainMap.keys()];
  const MX_CONCURRENCY = 5;

  for (let i = 0; i < domains.length; i += MX_CONCURRENCY) {
    const batch = domains.slice(i, i + MX_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (domain) => {
        const mxResult = await checkMxRecord(domain);
        return { domain, mxResult };
      })
    );

    for (const { domain, mxResult } of results) {
      const recipients = domainMap.get(domain);
      for (const recipient of recipients) {
        if (mxResult.hasMx === true) {
          valid.push({ ...recipient, validationStatus: "valid" });
        } else if (mxResult.hasMx === false) {
          risky.push({ ...recipient, validationStatus: "risky", reason: `No MX record for ${domain}` });
        } else {
          // Network error during check — treat as valid to not block
          valid.push({ ...recipient, validationStatus: "valid", reason: "MX check inconclusive" });
        }
      }
    }
  }

  return { valid, invalid, risky, suppressed };
}
