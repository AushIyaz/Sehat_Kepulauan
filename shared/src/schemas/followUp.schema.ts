import { z } from "zod";
import { FOLLOW_UP_STATUSES } from "../enums.js";
import { deviceDecisionSchema } from "./common.schema.js";

/** Stub Iterasi 3 — tindak lanjut pasca-rujukan. Bentuk akhir menyusul. */
export const createFollowUpSchema = z
  .object({
    client_mutation_id: z.string().min(8).max(128),
    referral_id: z.string().uuid(),
    scheduled_date: z.string().date().optional(),
    status: z.enum(FOLLOW_UP_STATUSES).default("DIPESAN"),
    notes: z.string().max(2000).optional(),
  })
  .merge(deviceDecisionSchema);
export type CreateFollowUpInput = z.infer<typeof createFollowUpSchema>;
