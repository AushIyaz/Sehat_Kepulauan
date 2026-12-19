import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { idempotency } from "../../middleware/idempotency.js";
import {
  getSyncConflicts,
  getSyncPull,
  postResolveConflict,
  postSyncPush,
} from "./sync.controller.js";

/**
 * Sinkronisasi F7. Semua endpoint butuh sesi; push wajib Idempotency-Key
 * berbasis DB. Konflik hanya dibuka untuk DINKES (bukan audit global RS).
 */
export const syncRouter = Router();
syncRouter.use(requireAuth);
syncRouter.get("/conflicts", requireRole("DINKES"), getSyncConflicts);
syncRouter.post(
  "/conflicts/:id/resolve",
  requireRole("DINKES"),
  idempotency,
  postResolveConflict,
);
syncRouter.get("/pull", getSyncPull);
syncRouter.post("/push", idempotency, postSyncPush);
