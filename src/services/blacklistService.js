import dns from "dns/promises";

/**
 * Common DNS-based Blackhole Lists (RBLs/DNSBLs) to check
 */
const BLACKLISTS = [
  { name: "Spamhaus ZEN", host: "zen.spamhaus.org" },
  { name: "Barracuda", host: "b.barracudacentral.org" },
  { name: "SpamCop", host: "bl.spamcop.net" },
  { name: "SORBS", host: "dnsbl.sorbs.net" },
  { name: "Spamhaus DBL (domain)", host: "dbl.spamhaus.org", type: "domain" },
  { name: "SURBL", host: "multi.surbl.org", type: "domain" },
  { name: "Invaluement", host: "dnsbl.invaluement.com" }
];

/**
 * Reverse an IP address for DNSBL lookup
 * e.g., "192.168.1.1" → "1.1.168.192"
 */
function reverseIp(ip) {
  return ip.split(".").reverse().join(".");
}

/**
 * Check if an IP is listed on a specific blacklist
 */
async function checkIpOnBlacklist(ip, blacklist) {
  const reversedIp = reverseIp(ip);
  const lookupHost = `${reversedIp}.${blacklist.host}`;

  try {
    const results = await dns.resolve4(lookupHost);
    // If we get a response, the IP is listed
    return {
      name: blacklist.name,
      host: blacklist.host,
      listed: true,
      responseCode: results[0] || "listed",
      message: `IP ${ip} is LISTED on ${blacklist.name}`
    };
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") {
      // Not listed
      return {
        name: blacklist.name,
        host: blacklist.host,
        listed: false,
        message: `IP ${ip} is clean on ${blacklist.name}`
      };
    }
    // DNS error - can't determine
    return {
      name: blacklist.name,
      host: blacklist.host,
      listed: null,
      error: err.message,
      message: `Could not check ${blacklist.name}: ${err.message}`
    };
  }
}

/**
 * Check if a domain is listed on a domain-based blacklist
 */
async function checkDomainOnBlacklist(domain, blacklist) {
  const lookupHost = `${domain}.${blacklist.host}`;

  try {
    const results = await dns.resolve4(lookupHost);
    return {
      name: blacklist.name,
      host: blacklist.host,
      listed: true,
      responseCode: results[0] || "listed",
      message: `Domain ${domain} is LISTED on ${blacklist.name}`
    };
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") {
      return {
        name: blacklist.name,
        host: blacklist.host,
        listed: false,
        message: `Domain ${domain} is clean on ${blacklist.name}`
      };
    }
    return {
      name: blacklist.name,
      host: blacklist.host,
      listed: null,
      error: err.message,
      message: `Could not check ${blacklist.name}: ${err.message}`
    };
  }
}

/**
 * Resolve a domain/hostname to IP for RBL checking
 */
async function resolveToIp(hostname) {
  try {
    const addresses = await dns.resolve4(hostname);
    return addresses[0] || null;
  } catch {
    return null;
  }
}

/**
 * Check a domain against all known blacklists.
 * First resolves the MX/A record to get the IP, then checks both domain-based and IP-based lists.
 */
export async function checkBlacklists(domain) {
  const ip = await resolveToIp(domain);
  const results = [];

  const ipBlacklists = BLACKLISTS.filter((b) => b.type !== "domain");
  const domainBlacklists = BLACKLISTS.filter((b) => b.type === "domain");

  // Check domain-based lists
  const domainChecks = domainBlacklists.map((bl) => checkDomainOnBlacklist(domain, bl));

  // Check IP-based lists (if IP resolved)
  const ipChecks = ip
    ? ipBlacklists.map((bl) => checkIpOnBlacklist(ip, bl))
    : ipBlacklists.map((bl) => ({
        name: bl.name,
        host: bl.host,
        listed: null,
        error: "Could not resolve domain to IP",
        message: `Could not resolve ${domain} to check ${bl.name}`
      }));

  const allResults = await Promise.allSettled([...domainChecks, ...ipChecks]);

  for (const result of allResults) {
    if (result.status === "fulfilled") {
      results.push(result.value);
    }
  }

  const listedOn = results.filter((r) => r.listed === true);
  const cleanOn = results.filter((r) => r.listed === false);
  const errors = results.filter((r) => r.listed === null);

  return {
    domain,
    ip: ip || "unresolved",
    totalChecked: results.length,
    listedCount: listedOn.length,
    cleanCount: cleanOn.length,
    errorCount: errors.length,
    isClean: listedOn.length === 0,
    results,
    listedOn,
    summary: listedOn.length === 0
      ? `✓ ${domain} is clean across all ${cleanOn.length} checked blacklists`
      : `⚠ ${domain} is LISTED on ${listedOn.length} blacklist(s): ${listedOn.map((r) => r.name).join(", ")}`
  };
}

/**
 * Quick check — returns just true/false if domain appears on any critical list
 */
export async function isBlacklisted(domain) {
  const result = await checkBlacklists(domain);
  return !result.isClean;
}
