import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

/**
 * AI Service — Handles all AI-powered content generation.
 * 
 * Uses OpenAI-compatible API (works with OpenAI, Groq, Together, local LLMs).
 * Set AI_API_KEY and AI_API_URL in .env to configure.
 * 
 * If no AI key is configured, falls back to template-based generation.
 */

async function callAI(messages, options = {}) {
  if (!env.ai.apiKey) {
    return null; // AI not configured, will use fallback
  }

  const { default: axios } = await import("axios");
  const candidateModels = [
    env.ai.model || "openai/gpt-oss-120b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "groq/compound-mini"
  ].filter((v, i, a) => a.indexOf(v) === i); // unique

  for (const modelName of candidateModels) {
    try {
      const response = await axios.post(
        `${env.ai.apiUrl}/chat/completions`,
        {
          model: modelName,
          messages,
          temperature: options.temperature || 0.7,
          max_tokens: options.maxTokens || 800
        },
        {
          headers: {
            "Authorization": `Bearer ${env.ai.apiKey}`,
            "Content-Type": "application/json"
          },
          timeout: 25000
        }
      );

      const content = response.data.choices[0]?.message?.content?.trim();
      if (content) {
        return content;
      }
    } catch (err) {
      logger.warn({ model: modelName, err: err.response?.data?.error?.message || err.message }, "AI model attempt failed, trying next");
    }
  }

  return null;
}

/**
 * Generate subject line variations for a cold email campaign.
 * 
 * @param {Object} opts
 * @param {string} opts.product - What you're selling/offering
 * @param {string} opts.audience - Target audience description
 * @param {string} opts.tone - Tone of voice (professional, casual, etc.)
 * @param {number} opts.count - Number of variations to generate
 * @returns {string[]} Array of subject lines
 */
export async function generateSubjectLines({ product, audience, tone, count = 5 }) {
  const messages = [
    {
      role: "system",
      content: "You are an expert cold email copywriter. Generate subject lines that are short (under 60 chars), curiosity-driven, personalized, and avoid spam triggers. No emojis unless requested. Return only the subject lines, one per line, numbered."
    },
    {
      role: "user",
      content: `Generate ${count} cold email subject line variations.

Product/Service: ${product}
Target Audience: ${audience}
Tone: ${tone || "professional but conversational"}

Requirements:
- Under 60 characters each
- No spam words (free, buy now, urgent, etc.)
- Create curiosity or provide value
- Personalization-ready (can include {{name}} or {{company}})
- Mix of styles: question, statement, value prop, pattern interrupt`
    }
  ];

  const result = await callAI(messages, { temperature: 0.8 });

  if (result) {
    // Parse numbered list
    const lines = result.split("\n")
      .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
      .filter((line) => line.length > 0 && line.length < 100);
    return lines.slice(0, count);
  }

  // Fallback: template-based subjects
  return generateFallbackSubjects(product, audience, count);
}

/**
 * Generate a full cold email body.
 * 
 * @param {Object} opts
 * @param {string} opts.product - What you're offering
 * @param {string} opts.audience - Target audience
 * @param {string} opts.valueProposition - Key value prop
 * @param {string} opts.tone - Tone of voice
 * @param {string} opts.cta - Call to action (book a call, reply, etc.)
 * @param {number} opts.wordCount - Target word count
 * @returns {string} Email body text
 */
export async function generateEmailBody({ product, audience, valueProposition, tone, cta, wordCount = 100 }) {
  const messages = [
    {
      role: "system",
      content: "You are an expert cold email copywriter. Write emails that are concise, personalized, and drive action. Use short paragraphs. No fluff. Include a clear CTA. Support personalization tokens like {{name}}, {{company}}, {{title}}."
    },
    {
      role: "user",
      content: `Write a cold email body (${wordCount} words max).

Product/Service: ${product}
Target Audience: ${audience}
Value Proposition: ${valueProposition || "not specified"}
Tone: ${tone || "professional, conversational"}
CTA: ${cta || "book a 15-min call"}

Requirements:
- Start with a hook (not "I hope this email finds you well")
- Keep it under ${wordCount} words
- Include {{name}} and {{company}} personalization tokens
- Short paragraphs (1-2 sentences each)
- End with a clear, low-pressure CTA
- No "I am writing to..." or "My name is..." openers`
    }
  ];

  const result = await callAI(messages, { temperature: 0.7, maxTokens: 800 });

  if (result) {
    return result;
  }

  // Fallback
  return generateFallbackBody(product, audience, cta);
}

/**
 * Generate reply suggestions based on received reply content.
 * 
 * @param {Object} opts
 * @param {string} opts.originalEmail - The email we sent
 * @param {string} opts.replyContent - What the prospect replied
 * @param {string} opts.context - Additional context (product, goal)
 * @returns {string[]} Array of suggested reply options
 */
export async function generateReplySuggestions({ originalEmail, replyContent, context }) {
  const messages = [
    {
      role: "system",
      content: "You are a sales development rep. Generate 3 professional reply options that move the conversation forward. Each reply should be different in approach: one direct, one value-add, one question-based. Keep each under 80 words."
    },
    {
      role: "user",
      content: `Generate 3 reply suggestions.

Our original email (summarized): ${originalEmail?.substring(0, 200) || "Cold outreach about our service"}

Prospect's reply: "${replyContent}"

Context: ${context || "B2B SaaS sales"}

Return exactly 3 options labeled [Option 1], [Option 2], [Option 3].`
    }
  ];

  const result = await callAI(messages, { temperature: 0.7, maxTokens: 600 });

  if (result) {
    // Parse options
    const options = result.split(/\[Option \d\]/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 10);
    return options.slice(0, 3);
  }

  // Fallback
  return [
    "Thanks for getting back to me! Would you be open to a quick 15-minute call this week to explore this further?",
    "I appreciate your response. Let me send over a brief case study that shows how we've helped similar companies. Would that be useful?",
    "Great to hear from you! What would be the best way to continue this conversation — email or a quick call?"
  ];
}

/**
 * Personalize an existing email body for a specific recipient using AI.
 */
export async function personalizeEmail({ template, recipientName, recipientCompany, recipientTitle, context }) {
  const messages = [
    {
      role: "system",
      content: "You are personalizing a cold email template for a specific recipient. Make subtle, natural modifications that show you've researched them. Don't change the core message, just make it feel personal. Keep the same length."
    },
    {
      role: "user",
      content: `Personalize this email for: ${recipientName}, ${recipientTitle} at ${recipientCompany}.

Template:
${template}

${context ? `Additional context about the recipient: ${context}` : ""}

Return only the personalized email text.`
    }
  ];

  const result = await callAI(messages, { temperature: 0.6, maxTokens: 800 });
  return result || template;
}

/**
 * Extract structured user profile data from raw resume text.
 */
/**
 * Extract structured user profile data from raw resume text.
 */
export async function extractProfileFromResumeText(resumeText) {
  if (!resumeText || resumeText.trim().length === 0) {
    return null;
  }

  const truncatedText = resumeText.substring(0, 5000);

  const messages = [
    {
      role: "system",
      content: `You are an expert HR resume parser. Analyze the resume and extract structured profile details.
Return ONLY a valid JSON object matching this exact structure:
{
  "fullName": "Candidate full name (e.g. Chandan Kushwaha)",
  "phone": "Phone number with country code (e.g. +91-7986341501)",
  "jobTitle": "Current or target title (e.g. Full Stack Developer, Frontend Engineer, MERN Developer)",
  "portfolioUrl": "Full URL starting with https:// (e.g. https://chandan.com or https://chandan-me.vercel.app)",
  "linkedinUrl": "Full LinkedIn URL starting with https:// (e.g. https://linkedin.com/in/username)",
  "githubUrl": "Full GitHub URL starting with https:// (e.g. https://github.com/username)",
  "location": "City, State, or Country (e.g. Punjab, India)",
  "skills": ["JavaScript", "TypeScript", "React.js", "Next.js", "Node.js", "MongoDB", "Docker", "Tailwind CSS"],
  "bio": "A professional 1-3 sentence summary of experience, key achievements, and core stack."
}`
    },
    {
      role: "user",
      content: `Resume content:\n\n${truncatedText}\n\nExtract and return only the JSON.`
    }
  ];

  const result = await callAI(messages, { temperature: 0.1, maxTokens: 1000 });

  if (result) {
    try {
      // Remove any reasoning tags like <think>...</think>
      const cleanResult = result.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
      const jsonStart = cleanResult.indexOf("{");
      const jsonEnd = cleanResult.lastIndexOf("}") + 1;
      if (jsonStart !== -1 && jsonEnd !== -1) {
        const parsed = JSON.parse(cleanResult.substring(jsonStart, jsonEnd));
        
        // Normalize URLs
        let portfolio = String(parsed.portfolioUrl || "").trim();
        if (portfolio && !/^https?:\/\//i.test(portfolio) && /\.[a-z]{2,}/i.test(portfolio)) {
          portfolio = `https://${portfolio}`;
        }

        let github = String(parsed.githubUrl || "").trim();
        if (github && !/^https?:\/\//i.test(github)) {
          github = `https://github.com/${github.replace(/^@/, "")}`;
        }

        let linkedin = String(parsed.linkedinUrl || "").trim();
        if (linkedin && !/^https?:\/\//i.test(linkedin)) {
          linkedin = `https://linkedin.com/in/${linkedin.replace(/^@/, "")}`;
        }

        return {
          fullName: String(parsed.fullName || "").trim(),
          phone: String(parsed.phone || "").trim(),
          jobTitle: String(parsed.jobTitle || "").trim(),
          portfolioUrl: portfolio,
          linkedinUrl: linkedin,
          githubUrl: github,
          location: String(parsed.location || "").trim(),
          skills: Array.isArray(parsed.skills) ? parsed.skills.map(s => String(s).trim()).filter(Boolean) : [],
          bio: String(parsed.bio || "").trim()
        };
      }
    } catch (err) {
      logger.error({ err: err.message }, "Failed to parse AI resume JSON, using heuristic fallback");
    }
  }

  // Heuristic Fallback
  return extractProfileFallback(resumeText);
}

function extractProfileFallback(text) {
  // Extract phone (supports +91-7986341501, 7986341501, (123) 456-7890, etc.)
  const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{4,6}/);
  
  // Extract email to guess full name if not found
  const emailMatch = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  
  // Extract URLs
  const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i) ||
                        text.match(/(?:linkedin\.com\/in\/|linkedin:\s*)([a-zA-Z0-9_-]+)/i);
  const githubMatch = text.match(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i) ||
                      text.match(/(?:github\.com\/|github:\s*)([a-zA-Z0-9_-]+)/i);
  const portfolioMatch = text.match(/https?:\/\/[a-zA-Z0-9.-]+\.(?:vercel\.app|netlify\.app|me|dev|io|com)(?:\/[a-zA-Z0-9_-]*)?/i) ||
                         text.match(/\b([a-zA-Z0-9-]+\.(?:com|me|dev|io|app))\b/i);

  // Extract common titles
  const titlePatterns = [
    /Full[\s-]?Stack\s+(?:Developer|Engineer)/i,
    /Frontend\s+(?:Developer|Engineer)/i,
    /Backend\s+(?:Developer|Engineer)/i,
    /MERN\s+(?:Stack\s+)?(?:Developer|Engineer)/i,
    /Software\s+(?:Engineer|Developer)/i,
    /Web\s+Developer/i,
    /React(?:\.js)?\s+Developer/i,
    /Node(?:\.js)?\s+Developer/i,
    /DevOps\s+Engineer/i
  ];
  let matchedTitle = "Full Stack Developer";
  for (const pat of titlePatterns) {
    const m = text.match(pat);
    if (m) {
      matchedTitle = m[0];
      break;
    }
  }

  // Extract location
  let location = "";
  const locMatch = text.match(/(?:Location|Based in|Address)?[:\s]*([A-Za-z\s]+,\s*[A-Za-z\s]+)/i);
  if (locMatch && !locMatch[1].toLowerCase().includes("university")) {
    location = locMatch[1].trim();
  }

  // Extract skills
  const commonSkills = [
    "React.js", "React", "Next.js", "Node.js", "Express.js", "Express", "MongoDB",
    "JavaScript", "TypeScript", "Angular", "Vue.js", "HTML5", "CSS3", "Tailwind CSS",
    "Redux", "Redux Toolkit", "RESTful APIs", "WebSockets", "Docker", "Git", "CI/CD",
    "Vercel", "Netlify", "Postman", "Jest", "SQL", "PostgreSQL", "Firebase", "Python",
    "Figma", "AWS", "Mongoose", "React Native"
  ];
  const matchedSkills = commonSkills.filter(s => new RegExp(`\\b${s.replace(".", "\\.")}\\b`, "i").test(text));

  // Extract Summary
  let summary = "";
  const summaryMatch = text.match(/(?:SUMMARY|PROFESSIONAL SUMMARY|ABOUT ME|OBJECTIVE)\s*\n([\s\S]{30,400}?)(?=\n[A-Z\s]{4,}|\n\n)/i);
  if (summaryMatch) {
    summary = summaryMatch[1].replace(/\s+/g, " ").trim();
  }

  // Name from header
  const lines = text.trim().split("\n").map(l => l.trim()).filter(Boolean);
  let name = lines[0] || "";
  if (name.length > 40 || /^(resume|curriculum|cv)/i.test(name)) {
    if (emailMatch) {
      name = emailMatch[1].split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase());
    }
  }

  let formattedLinkedin = linkedinMatch ? (linkedinMatch[0].startsWith("http") ? linkedinMatch[0] : `https://linkedin.com/in/${linkedinMatch[1] || linkedinMatch[0]}`) : "";
  let formattedGithub = githubMatch ? (githubMatch[0].startsWith("http") ? githubMatch[0] : `https://github.com/${githubMatch[1] || githubMatch[0]}`) : "";
  let formattedPortfolio = portfolioMatch ? (portfolioMatch[0].startsWith("http") ? portfolioMatch[0] : `https://${portfolioMatch[1] || portfolioMatch[0]}`) : "";

  return {
    fullName: name,
    phone: phoneMatch ? phoneMatch[0].trim() : "",
    jobTitle: matchedTitle,
    portfolioUrl: formattedPortfolio,
    linkedinUrl: formattedLinkedin,
    githubUrl: formattedGithub,
    location: location,
    skills: matchedSkills.length > 0 ? matchedSkills : ["React.js", "Node.js", "JavaScript", "MongoDB"],
    bio: summary || `${matchedTitle} with experience building scalable web applications.`
  };
}


/**
 * Predict variant performance, generate optimized versions, scores, and objection analysis.
 * 
 * @param {Object} opts
 * @param {string} opts.subject - Original subject
 * @param {string} opts.body - Original body
 * @param {string} opts.audience - Target audience
 * @returns {Promise<Object[]>} Array of variants with subject, body, score, and objectionAnalysis
 */
export async function predictVariantPerformance({ subject, body, audience }) {
  const messages = [
    {
      role: "system",
      content: "You are an expert cold email conversion rate optimizer and AI copywriter. Your job is to take an original email draft and generate 3 optimized variants (different angles: e.g. direct, value-focused, curious). For each variant, predict a reply probability score (0 to 100) and provide a short objection analysis. Output MUST be valid JSON matching this schema: [{\"variantName\": \"Variant 1 (Value-focused)\", \"subject\": \"...\", \"body\": \"...\", \"score\": 85, \"objectionAnalysis\": \"...\"}, ...]"
    },
    {
      role: "user",
      content: `Original Subject: ${subject}
Original Body: ${body}
Target Audience: ${audience || "general business B2B"}

Generate 3 optimized variants in JSON format.`
    }
  ];

  const result = await callAI(messages, { temperature: 0.8, maxTokens: 1200 });

  if (result) {
    try {
      // Find JSON block if returned with markdown wrapper
      const jsonStart = result.indexOf("[");
      const jsonEnd = result.lastIndexOf("]") + 1;
      if (jsonStart !== -1 && jsonEnd !== -1) {
        const jsonStr = result.substring(jsonStart, jsonEnd);
        return JSON.parse(jsonStr);
      }
    } catch (err) {
      logger.error({ err: err.message, result }, "Failed to parse AI variant JSON");
    }
  }

  // Fallback variants if AI is unavailable or fails to parse
  return [
    {
      variantName: "Variant 1 (Value-focused)",
      subject: `Q2 Partnership Proposal: Streamlining Workflows & Reducing Costs`,
      body: `Hi {{name}},\n\nHope you're well. I've finalized the proposal based on our discussion. It focuses heavily on workflow optimization and identified significant cost savings. Check the attachment. Would next Tuesday work for a quick call?\n\nBest,\nMark`,
      score: 94,
      objectionAnalysis: "High focus on value, low friction risk: low."
    },
    {
      variantName: "Variant 2 (Optimizing Workflows)",
      subject: `Optimizing Workflows: Q2 Proposal & Key Findings`,
      body: `Hello {{name}},\n\nI've outlined the Q2 partnership strategy. Our analytics show substantial improvements in workflow efficiency. The attached report details the methodology. Can we discuss next week?\n\nBest, Mark.`,
      score: 76,
      objectionAnalysis: "Clear value proposition; potential questions on implementation timeline."
    },
    {
      variantName: "Variant 3 (Curiosity-focused)",
      subject: `Re: Following Up - Proposal`,
      body: `Hi {{name}},\n\nFollowing up. I have the Q2 proposal ready. It covers workflow optimization. Please review the attached. Are you free for a call?\n\nRegards, Mark`,
      score: 41,
      objectionAnalysis: "Generic subject/content; lacks specific value; high risk of non-response."
    }
  ];
}

// ─── Fallback generators (when AI is not configured) ───

function generateFallbackSubjects(product, audience, count) {
  const templates = [
    `Quick question about {{company}}'s ${product ? "approach to " + product : "growth"}`,
    `{{name}}, thought this might help with ${product || "your team"}`,
    `Idea for {{company}} — worth 2 minutes?`,
    `${audience || "Teams like yours"} are seeing 3x results with this`,
    `Can I share something relevant to {{company}}?`,
    `{{name}} — quick thought on ${product || "scaling"}`,
    `Noticed something about {{company}}`,
    `Question about {{company}}'s current ${product || "strategy"}`
  ];

  return templates.slice(0, count);
}

function generateFallbackBody(product, audience, cta) {
  return `Hi {{name}},

I noticed {{company}} is growing and thought this might be relevant.

We help ${audience || "teams like yours"} with ${product || "scaling outreach"} — and the results have been pretty impressive for similar companies.

Would you be open to a ${cta || "quick 15-minute chat"} to see if this could work for {{company}} too?

Either way, happy to share some insights that might be useful.

Best,`;
}

