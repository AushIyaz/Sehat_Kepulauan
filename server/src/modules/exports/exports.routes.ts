import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { getFhirBundle, getReferralsCsv } from "./exports.controller.js";

/** F11 ekspor: hanya DINKES; tanpa PII mentah. */
export const exportsRouter = Router();
exportsRouter.use(requireAuth, requireRole("DINKES"));
exportsRouter.get("/exports/referrals.csv", getReferralsCsv);
exportsRouter.get("/fhir/Bundle", getFhirBundle);
