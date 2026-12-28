import axios from "axios";

const SPAM_KEYWORDS = [
  "free", "buy now", "urgent", "winner", "cash", "prize", "guaranteed",
  "investment", "crypto", "billion", "dollars", "congratulations",
  "act now", "limited time", "exclusive deal", "no cost", "save big"
];

export async function validateContent(subject, body) {
  const content = `${subject} ${body}`.toLowerCase();
  const spamMatches = SPAM_KEYWORDS.filter(word => content.includes(word));
  
  // Basic spam score calculation
  const score = Math.min(10, spamMatches.length * 2);
  
  // Extract and validate links
  const urlPattern = /https?:\/\/[^\s/$.?#].[^\s]*/gi;
  const urls = body.match(urlPattern) || [];
  const linkReport = [];

  for (const url of urls) {
    try {
      const response = await axios.head(url, { timeout: 3000 });
      linkReport.push({ url, status: response.status, ok: true });
    } catch (error) {
      linkReport.push({ 
        url, 
        status: error.response?.status || "Error", 
        ok: false,
        message: error.message 
      });
    }
  }

  return {
    spamScore: score,
    spamKeywords: spamMatches,
    links: linkReport,
    recommendation: score > 5 ? "High spam risk - consider rephrasing." : score > 2 ? "Moderate spam risk." : "Looks good!"
  };
}
