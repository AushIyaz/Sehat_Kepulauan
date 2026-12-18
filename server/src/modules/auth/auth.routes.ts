import { Router } from "express";
import {
  requireAuth,
  requireAuthForSessionStatus,
  requireAuthForWipeAck,
  requireLimitedAuth,
  requireRole,
} from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getAdminDevices,
  getSession,
  postLogin,
  postLogout,
  postMfaEnroll,
  postMfaVerify,
  postRefresh,
  postRemoteWipe,
  postRevokeDevice,
  postWipeAck,
} from "./auth.controller.js";

/**
 * Route F8 (dipasang di `/api/v1`). Urutan middleware disengaja:
 * autentikasi/RBAC dulu (default-deny), baru idempotency DB, lalu handler.
 * Semua mutasi wajib Idempotency-Key (`idempotency` menolak bila hilang).
 */
export const authRouter = Router();

authRouter.post("/auth/login", idempotency, postLogin);
authRouter.post(
  "/auth/mfa/enroll",
  requireLimitedAuth(["MFA_ENROLLMENT", "ACCESS"]),
  idempotency,
  postMfaEnroll,
);
authRouter.post(
  "/auth/mfa/verify",
  requireLimitedAuth(["MFA_CHALLENGE", "MFA_ENROLLMENT"]),
  idempotency,
  postMfaVerify,
);
authRouter.post("/auth/refresh", idempotency, postRefresh);
authRouter.post("/auth/logout", requireAuth, idempotency, postLogout);
authRouter.get("/auth/session", requireAuthForSessionStatus, getSession);

authRouter.get(
  "/admin/devices",
  requireAuth,
  requireRole("DINKES"),
  getAdminDevices,
);
authRouter.post(
  "/admin/devices/:id/revoke",
  requireAuth,
  requireRole("DINKES"),
  idempotency,
  postRevokeDevice,
);
authRouter.post(
  "/admin/devices/:id/wipe",
  requireAuth,
  requireRole("DINKES"),
  idempotency,
  postRemoteWipe,
);
authRouter.post(
  "/devices/:id/wipe-ack",
  requireAuthForWipeAck,
  idempotency,
  postWipeAck,
);
