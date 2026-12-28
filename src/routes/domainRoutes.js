import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireFeature } from "../middleware/planGate.js";
import {
  listDomains,
  addDomain,
  getDomain,
  checkDomainDns,
  deleteDomain
} from "../controllers/domainController.js";

export const domainRoutes = Router();

domainRoutes.use(requireAuth);

domainRoutes.get("/", listDomains);
domainRoutes.post("/", requireFeature("customDomains"), addDomain);
domainRoutes.get("/:id", getDomain);
domainRoutes.post("/:id/check", checkDomainDns);
domainRoutes.delete("/:id", deleteDomain);
