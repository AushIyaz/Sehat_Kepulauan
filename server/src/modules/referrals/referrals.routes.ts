import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getReferrals, postReferral } from "./referrals.controller.js";

export const referralsRouter = Router();
referralsRouter.get("/", getReferrals);
// Mutasi wajib Idempotency-Key (AGENTS.md §3).
referralsRouter.post("/", requireIdempotencyKey, postReferral);
