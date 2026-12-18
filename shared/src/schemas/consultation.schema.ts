import { z } from "zod";
import { CONSULTATION_STATUSES } from "../enums.js";
import { deviceDecisionSchema } from "./common.schema.js";

/** Stub Iterasi 2 — konsultasi jarak jauh. Belum ada logika bisnis. */
export const createConsultationSchema = z
  .object({
    client_mutation_id: z.string().min(8).max(128),
    referral_id: z.string().uuid().optional(),
    subject: z.string().min(1).max(200),
    message: z.string().min(1).max(5000),
    status: z.enum(CONSULTATION_STATUSES).default("DIAJUKAN"),
  })
  .merge(deviceDecisionSchema);
export type CreateConsultationInput = z.infer<typeof createConsultationSchema>;
