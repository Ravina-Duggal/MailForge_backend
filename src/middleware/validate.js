/**
 * Express middleware factory that validates request body/query/params using Zod schemas.
 * 
 * Usage:
 *   import { validate } from "../middleware/validate.js";
 *   import { createCampaignSchema } from "../validators/campaignValidators.js";
 *   router.post("/", validate(createCampaignSchema), createCampaign);
 */
export function validate(schema, source = "body") {
  return (req, res, next) => {
    const data = req[source];
    const result = schema.safeParse(data);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message
      }));

      return res.status(400).json({
        message: "Validation failed",
        errors
      });
    }

    // Replace with parsed/transformed data
    req[source] = result.data;
    next();
  };
}

/**
 * Validate query parameters
 */
export function validateQuery(schema) {
  return validate(schema, "query");
}

/**
 * Validate URL params
 */
export function validateParams(schema) {
  return validate(schema, "params");
}
