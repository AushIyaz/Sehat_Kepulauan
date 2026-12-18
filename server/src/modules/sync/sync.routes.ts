import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getSyncConflicts, postSyncPush } from "./sync.controller.js";

export const syncRouter = Router();
syncRouter.get("/conflicts", getSyncConflicts);
syncRouter.post("/push", requireIdempotencyKey, postSyncPush);
