import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getPatientById,
  postMatchCheck,
  postMergePatient,
  postPatient,
} from "./patients.controller.js";

/**
 * Pasien tanpa akun. TRANSPORT tidak pernah boleh mengakses data klinis
 * (default-deny); route spesifik didaftarkan sebelum `/:id`.
 */
export const patientsRouter = Router();
patientsRouter.use(requireAuth);

patientsRouter.post(
  "/match-check",
  requireRole("PUSKESMAS", "RS"),
  idempotency,
  postMatchCheck,
);
patientsRouter.post(
  "/merge",
  requireRole("DINKES"),
  idempotency,
  postMergePatient,
);
patientsRouter.post(
  "/",
  requireRole("PUSKESMAS", "RS"),
  idempotency,
  postPatient,
);
patientsRouter.get(
  "/:id",
  requireRole("PUSKESMAS", "RS", "DINKES"),
  getPatientById,
);
