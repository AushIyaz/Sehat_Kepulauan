import { Router } from "express";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { getConsultations, postConsultation } from "./consultations.controller.js";

export const consultationsRouter = Router();
consultationsRouter.get("/", getConsultations);
consultationsRouter.post("/", requireIdempotencyKey, postConsultation);
