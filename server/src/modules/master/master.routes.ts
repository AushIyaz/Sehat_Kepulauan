import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { getFacilities, getIcd10, getVillages } from "./master.controller.js";

/**
 * Data master untuk cache PWA. Semua peran internal terautentikasi boleh
 * membaca (tidak ada PII pasien); tidak ada endpoint tulis di sini.
 */
export const masterRouter = Router();
masterRouter.use(requireAuth);
masterRouter.get("/facilities", getFacilities);
masterRouter.get("/villages", getVillages);
masterRouter.get("/icd10", getIcd10);
