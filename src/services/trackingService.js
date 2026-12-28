import { env } from "../config/env.js";

/**
 * Rewrite all links in HTML content to pass through our click tracker.
 * Each link gets a unique tracking URL that redirects to the real destination.
 */
export function rewriteLinksForTracking(html, campaignId, recipientId) {
  if (!html) return html;

  // Match href attributes in anchor tags
  const linkRegex = /href="(https?:\/\/[^"]+)"/gi;

  return html.replace(linkRegex, (match, url) => {
    // Don't rewrite unsubscribe links (they're already our own)
    if (url.includes("/unsubscribe/") || url.includes("/track/")) {
      return match;
    }

    const encodedUrl = encodeURIComponent(url);
    const trackingUrl = `${env.trackingBaseUrl}/api/campaigns/${campaignId}/track/click/${recipientId}?url=${encodedUrl}`;
    return `href="${trackingUrl}"`;
  });
}

/**
 * Generate the open tracking pixel URL
 */
export function getOpenTrackingPixelUrl(campaignId, recipientId) {
  return `${env.trackingBaseUrl}/api/campaigns/${campaignId}/track/open/${recipientId}`;
}

/**
 * Generate the unsubscribe URL for a recipient
 */
export function getUnsubscribeUrl(campaignId, recipientId) {
  return `${env.trackingBaseUrl}/api/campaigns/${campaignId}/unsubscribe/${recipientId}`;
}

/**
 * Add unsubscribe header and footer link to email HTML
 */
export function addUnsubscribeElements(html, campaignId, recipientId) {
  const unsubUrl = getUnsubscribeUrl(campaignId, recipientId);

  // Add footer with unsubscribe link
  const footer = `
    <div style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #94a3b8;">
      <a href="${unsubUrl}" style="color: #64748b; text-decoration: underline;">Unsubscribe</a> from future emails.
    </div>
  `;

  // Inject before closing body tag or at the end
  if (html.includes("</body>")) {
    return html.replace("</body>", `${footer}</body>`);
  }
  return html + footer;
}

/**
 * Generate List-Unsubscribe headers for the email
 */
export function getUnsubscribeHeaders(campaignId, recipientId) {
  const unsubUrl = getUnsubscribeUrl(campaignId, recipientId);
  return {
    "List-Unsubscribe": `<${unsubUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
  };
}
