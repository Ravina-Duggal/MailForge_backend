import { Domain } from "../models/Domain.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { encryptValue, decryptValue } from "../utils/encryption.js";
import {
  generateDkimKeys,
  buildDkimTxtRecord,
  buildSpfRecord,
  generateVerificationToken,
  runAllDnsChecks
} from "../services/dnsService.js";

function serializeDomain(doc) {
  return {
    id: doc._id,
    domain: doc.domain,
    status: doc.status,
    dkimSelector: doc.dkimSelector,
    dkimPublicKey: doc.dkimPublicKey,
    domainVerificationToken: doc.domainVerificationToken,
    dnsChecks: doc.dnsChecks,
    verifiedAt: doc.verifiedAt,
    lastCheckedAt: doc.lastCheckedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    // DNS record instructions
    dnsInstructions: doc.dkimPublicKey
      ? {
          dkim: {
            type: "TXT",
            host: `${doc.dkimSelector}._domainkey.${doc.domain}`,
            value: buildDkimTxtRecord(doc.dkimPublicKey)
          },
          spf: {
            type: "TXT",
            host: doc.domain,
            value: buildSpfRecord()
          },
          domainVerification: {
            type: "TXT",
            host: doc.domain,
            value: doc.domainVerificationToken || ""
          }
        }
      : null
  };
}

// GET /api/domains
export const listDomains = asyncHandler(async (req, res) => {
  const domains = await Domain.find({ user: req.user._id }).sort({ createdAt: -1 });
  res.json({ items: domains.map(serializeDomain) });
});

// POST /api/domains
export const addDomain = asyncHandler(async (req, res) => {
  const { domain } = req.body;

  if (!domain || !domain.trim()) {
    return res.status(400).json({ message: "Domain is required." });
  }

  const normalized = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  const existing = await Domain.findOne({ user: req.user._id, domain: normalized });
  if (existing) {
    return res.status(409).json({ message: "You have already added this domain.", item: serializeDomain(existing) });
  }

  // Generate DKIM keypair
  const { publicKey, privateKey } = generateDkimKeys();
  const encryptedPrivateKey = encryptValue(privateKey);
  const verificationToken = generateVerificationToken();

  const domainDoc = await Domain.create({
    user: req.user._id,
    domain: normalized,
    dkimSelector: "mailer",
    dkimPublicKey: publicKey,
    dkimPrivateKey: encryptedPrivateKey,
    domainVerificationToken: verificationToken,
    status: "dns_pending",
    dnsChecks: {
      spf: { status: "pending" },
      dkim: { status: "pending" },
      domainVerification: { status: "pending" }
    }
  });

  res.status(201).json({ item: serializeDomain(domainDoc), message: "Domain added. Please configure the DNS records below." });
});

// POST /api/domains/:id/check
export const checkDomainDns = asyncHandler(async (req, res) => {
  const domainDoc = await Domain.findOne({ _id: req.params.id, user: req.user._id });

  if (!domainDoc) {
    return res.status(404).json({ message: "Domain not found." });
  }

  const { spf, dkim, ownership, dmarc } = await runAllDnsChecks(
    domainDoc.domain,
    domainDoc.dkimSelector,
    domainDoc.domainVerificationToken
  );

  domainDoc.dnsChecks = {
    spf: { status: spf.status, record: spf.record || "", checkedAt: new Date() },
    dkim: { status: dkim.status, record: dkim.record || "", checkedAt: new Date() },
    dmarc: { status: dmarc.status, record: dmarc.record || "", policy: dmarc.policy || "", checkedAt: new Date() },
    domainVerification: { status: ownership.status, checkedAt: new Date() }
  };
  domainDoc.lastCheckedAt = new Date();

  const allPassed = spf.status === "pass" && dkim.status === "pass" && ownership.status === "pass";

  if (allPassed) {
    domainDoc.status = "verified";
    domainDoc.verifiedAt = new Date();
  } else {
    domainDoc.status = "dns_pending";
  }

  await domainDoc.save();

  res.json({
    item: serializeDomain(domainDoc),
    checks: { spf, dkim, dmarc, ownership },
    allPassed,
    dmarcWarning: dmarc.status === "fail" ? dmarc.message : null,
    message: allPassed
      ? "All DNS records verified! Your domain is now ready for sending."
      : "Some DNS records are not yet in place. DNS changes can take up to 48 hours to propagate."
  });
});

// GET /api/domains/:id
export const getDomain = asyncHandler(async (req, res) => {
  const domainDoc = await Domain.findOne({ _id: req.params.id, user: req.user._id });
  if (!domainDoc) return res.status(404).json({ message: "Domain not found." });
  res.json({ item: serializeDomain(domainDoc) });
});

// DELETE /api/domains/:id
export const deleteDomain = asyncHandler(async (req, res) => {
  await Domain.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  res.status(204).send();
});
