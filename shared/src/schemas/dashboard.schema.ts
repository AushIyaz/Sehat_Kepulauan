import { z } from "zod";

/** F9 Dasbor MOV (DINKES) — agregat read-only tanpa PII. */
export const movStatusCountSchema = z.object({
  status: z.string(),
  count: z.number().int().min(0),
});

export const movVillageCountSchema = z.object({
  village_code: z.string().nullable(),
  village_name: z.string().nullable(),
  count: z.number().int().min(0),
});

export const movDelaySummarySchema = z.object({
  weather_updates: z.number().int().min(0),
  operational_updates: z.number().int().min(0),
  weather_delay_minutes: z.number().int().min(0),
  operational_delay_minutes: z.number().int().min(0),
  by_weather_code: z.record(z.string(), z.number().int().min(0)),
});

export const movDashboardSchema = z.object({
  total_referrals: z.number().int().min(0),
  by_status: z.array(movStatusCountSchema),
  avg_response_minutes: z.number().min(0).nullable(),
  by_village: z.array(movVillageCountSchema),
  delay: movDelaySummarySchema,
  generated_at: z.string().datetime({ offset: true }),
});
export type MovDashboard = z.infer<typeof movDashboardSchema>;
