import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getOperations,
  getReferralById,
  getReferrals,
  getSummary,
  patchReferralStatus,
  patchReferralSupplement,
  postReferral,
} from "./referrals.controller.js";
import {
  getPrefill,
  getSummary as getClinicalSummary,
  putSummary,
} from "../clinicalSummaries/clinicalSummaries.controller.js";
import { postReferralFollowUp } from "../followUps/followUps.controller.js";

/**
 * Rute rujukan F1/F2/F3/F4. Route statis (`/operations`, `/summary`)
 * WAJIB didaftarkan sebelum `/:id` agar tidak tertangkap sebagai UUID.
 * TRANSPORT tidak pernah diberi akses ke data klinis.
 */
export const referralsRouter = Router();
referralsRouter.use(requireAuth);

referralsRouter.get(
  "/operations",
  requireRole("RS"),
  getOperations,
);
referralsRouter.get(
  "/summary",
  requireRole("PUSKESMAS"),
  getSummary,
);
referralsRouter.get(
  "/",
  requireRole("PUSKESMAS", "RS", "DINKES"),
  getReferrals,
);
referralsRouter.post(
  "/",
  requireRole("PUSKESMAS"),
  idempotency,
  postReferral,
);
// F5: ringkasan klinis + prefill (RS tulis; Puskesmas/DINKES read-only).
referralsRouter.get(
  "/:id/clinical-summary",
  requireRole("PUSKESMAS", "RS", "DINKES"),
  getClinicalSummary,
);
referralsRouter.get(
  "/:id/clinical-summary/prefill",
  requireRole("RS"),
  getPrefill,
);
referralsRouter.put(
  "/:id/clinical-summary",
  requireRole("RS"),
  idempotency,
  putSummary,
);
// F6: rujuk balik/instruksi pasca-rawat dari RS (setelah SERVED).
referralsRouter.post(
  "/:id/follow-ups",
  requireRole("RS"),
  idempotency,
  postReferralFollowUp,
);

referralsRouter.get(
  "/:id",
  requireRole("PUSKESMAS", "RS", "DINKES"),
  getReferralById,
);
referralsRouter.patch(
  "/:id/status",
  requireRole("RS", "PUSKESMAS"),
  idempotency,
  patchReferralStatus,
);
referralsRouter.patch(
  "/:id/supplement",
  requireRole("PUSKESMAS"),
  idempotency,
  patchReferralSupplement,
);
