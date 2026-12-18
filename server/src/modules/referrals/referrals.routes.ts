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
