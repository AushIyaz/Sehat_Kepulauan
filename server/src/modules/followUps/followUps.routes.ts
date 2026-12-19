import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getFollowUpSummary,
  getFollowUps,
  patchFollowUp,
} from "./followUps.controller.js";

/**
 * Tindak lanjut 14 hari (F6): hanya Puskesmas asal yang boleh melihat
 * dan menandai selesai. TRANSPORT/RS/DINKES ditolak 403.
 */
export const followUpsRouter = Router();
followUpsRouter.use(requireAuth);
followUpsRouter.get("/summary", requireRole("PUSKESMAS"), getFollowUpSummary);
followUpsRouter.get("/", requireRole("PUSKESMAS"), getFollowUps);
followUpsRouter.patch(
  "/:id",
  requireRole("PUSKESMAS"),
  idempotency,
  patchFollowUp,
);
