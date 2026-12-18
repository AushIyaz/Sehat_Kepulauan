import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  getTransportAssignments,
  getTransportUpdates,
  postTransportUpdate,
} from "./transport.controller.js";

export const transportRouter = Router();
transportRouter.get("/", getTransportUpdates);
transportRouter.post("/", requireIdempotencyKey, postTransportUpdate);

/** Router guardrail F8/US-TRP-01: penugasan hanya untuk peran TRANSPORT. */
export const transportAssignmentsRouter = Router();
transportAssignmentsRouter.get(
  "/assignments",
  requireAuth,
  requireRole("TRANSPORT"),
  getTransportAssignments,
);
