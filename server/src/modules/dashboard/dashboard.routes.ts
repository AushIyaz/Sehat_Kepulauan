import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { getMov } from "./dashboard.controller.js";

/** F9 Dasbor MOV: agregat read-only khusus DINKES. */
export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requireRole("DINKES"));
dashboardRouter.get("/mov", getMov);
