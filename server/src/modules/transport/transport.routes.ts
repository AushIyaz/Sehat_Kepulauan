import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getTransportUpdates, postTransportUpdate } from "./transport.controller.js";

export const transportRouter = Router();
transportRouter.get("/", getTransportUpdates);
transportRouter.post("/", requireIdempotencyKey, postTransportUpdate);
