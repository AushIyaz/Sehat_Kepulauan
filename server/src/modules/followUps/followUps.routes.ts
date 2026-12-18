import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getFollowUps, postFollowUp } from "./followUps.controller.js";

export const followUpsRouter = Router();
followUpsRouter.get("/", getFollowUps);
followUpsRouter.post("/", requireIdempotencyKey, postFollowUp);
