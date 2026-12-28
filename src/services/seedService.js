import { Template } from "../models/Template.js";
import { STARTER_TEMPLATES } from "../utils/campaignHelpers.js";

export async function ensureDefaultTemplateForUser(userId) {
  const existingTemplates = await Template.find({ user: userId });
  const existingNames = new Set(existingTemplates.map(t => t.name));

  // Seed missing starter templates for the user
  for (const starter of STARTER_TEMPLATES) {
    if (!existingNames.has(starter.name)) {
      await Template.create({
        user: userId,
        name: starter.name,
        subject: starter.subject,
        body: starter.body,
        isDefault: !!starter.isDefault
      });
    }
  }

  // Upgrade starter templates and clean legacy "Default Simple Template" or personal contact info
  for (const t of existingTemplates) {
    if (t.name === "Default Simple Template" || t.body.includes("ck425789@gmail.com") || t.body.includes("79863-41501")) {
      const matching = STARTER_TEMPLATES.find(s => s.name === t.name) || STARTER_TEMPLATES[0];
      t.name = matching.name;
      t.subject = matching.subject;
      t.body = matching.body;
      t.isDefault = !!matching.isDefault;
      await t.save();
    }
  }
}

