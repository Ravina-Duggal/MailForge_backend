import dns from "dns/promises";
import crypto from "crypto";

/**
 * Generate a DKIM RSA keypair (2048-bit)
 * Returns { publicKey, privateKey } in PEM format
 */
export function generateDkimKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" }
  });
  return { privateKey, publicKey };
}

/**
 * Extract the raw base64 public key from PEM (for DNS TXT record)
 */
export function extractDkimPublicKeyForDns(publicKeyPem) {
  return publicKeyPem
    .replace(/-----BEGIN RSA PUBLIC KEY-----/, "")
    .replace(/-----END RSA PUBLIC KEY-----/, "")
    .replace(/\n/g, "")
    .trim();
}

/**
 * Build the DKIM TXT record value that the user needs to add to DNS
 */
export function buildDkimTxtRecord(publicKeyPem) {
  const rawKey = extractDkimPublicKeyForDns(publicKeyPem);
  return `v=DKIM1; k=rsa; p=${rawKey}`;
}

/**
 * Build the SPF TXT record suggestion for the domain
 */
export function buildSpfRecord() {
  return `v=spf1 include:_spf.google.com include:sendgrid.net ~all`;
}

/**
 * Generate a unique domain ownership verification token
 */
export function generateVerificationToken() {
  return `mail-verify=${crypto.randomBytes(16).toString("hex")}`;
}

/**
 * Check if the domain has the correct SPF record in DNS
 */
export async function checkSpfRecord(domain) {
  try {
    const txtRecords = await dns.resolveTxt(domain);
    const flat = txtRecords.map((r) => r.join(""));
    const spfRecord = flat.find((r) => r.startsWith("v=spf1"));

    if (!spfRecord) {
      return { status: "fail", record: null, message: "No SPF record found for this domain." };
    }

    return { status: "pass", record: spfRecord, message: "SPF record found." };
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") {
      return { status: "fail", record: null, message: "Domain not found or has no TXT records." };
    }
    return { status: "fail", record: null, message: err.message };
  }
}

/**
 * Check if the DKIM record exists at: {selector}._domainkey.{domain}
 */
export async function checkDkimRecord(domain, selector = "mailer") {
  const dkimHost = `${selector}._domainkey.${domain}`;
  try {
    const txtRecords = await dns.resolveTxt(dkimHost);
    const flat = txtRecords.map((r) => r.join(""));
    const dkimRecord = flat.find((r) => r.includes("v=DKIM1"));

    if (!dkimRecord) {
      return {
        status: "fail",
        record: null,
        message: `No DKIM record found at ${dkimHost}`
      };
    }

    return { status: "pass", record: dkimRecord, message: "DKIM record found." };
  } catch (err) {
    return {
      status: "fail",
      record: null,
      message: `Could not resolve DKIM record at ${dkimHost}: ${err.message}`
    };
  }
}

/**
 * Verify domain ownership by checking for a specific TXT record at the domain root
 */
export async function checkDomainVerificationToken(domain, token) {
  try {
    const txtRecords = await dns.resolveTxt(domain);
    const flat = txtRecords.map((r) => r.join(""));
    const found = flat.some((r) => r.includes(token));
    return {
      status: found ? "pass" : "fail",
      message: found
        ? "Domain ownership verified."
        : `Token not found. Please add a TXT record with value: ${token}`
    };
  } catch (err) {
    return {
      status: "fail",
      message: `DNS lookup failed: ${err.message}`
    };
  }
}

/**
 * Run all DNS checks for a domain
 */
export async function runAllDnsChecks(domain, selector, verificationToken) {
  const [spf, dkim, ownership, dmarc] = await Promise.all([
    checkSpfRecord(domain),
    checkDkimRecord(domain, selector),
    checkDomainVerificationToken(domain, verificationToken),
    checkDmarcRecord(domain)
  ]);

  return { spf, dkim, ownership, dmarc };
}

/**
 * Check if the domain has a DMARC record at _dmarc.{domain}
 */
export async function checkDmarcRecord(domain) {
  const dmarcHost = `_dmarc.${domain}`;
  try {
    const txtRecords = await dns.resolveTxt(dmarcHost);
    const flat = txtRecords.map((r) => r.join(""));
    const dmarcRecord = flat.find((r) => r.startsWith("v=DMARC1"));

    if (!dmarcRecord) {
      return {
        status: "fail",
        record: null,
        message: `No DMARC record found at ${dmarcHost}. Add a TXT record like: v=DMARC1; p=none; rua=mailto:dmarc@${domain}`
      };
    }

    // Parse policy
    const policyMatch = dmarcRecord.match(/p=(\w+)/);
    const policy = policyMatch ? policyMatch[1] : "unknown";

    return {
      status: "pass",
      record: dmarcRecord,
      policy,
      message: `DMARC record found with policy: ${policy}`
    };
  } catch (err) {
    return {
      status: "fail",
      record: null,
      message: `Could not resolve DMARC record at ${dmarcHost}: ${err.message}`
    };
  }
}
