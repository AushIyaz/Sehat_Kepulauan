import type { MovDashboard } from "@sehatkepulauan/shared";
import {
  avgResponseMinutes,
  delaySummary,
  statusDistribution,
  totalReferrals,
  villageDistribution,
} from "./dashboard.repository.js";

export async function getMovDashboard(): Promise<MovDashboard> {
  const [total, byStatus, avg, byVillage, delay] = await Promise.all([
    totalReferrals(),
    statusDistribution(),
    avgResponseMinutes(),
    villageDistribution(),
    delaySummary(),
  ]);
  return {
    total_referrals: total,
    by_status: byStatus,
    avg_response_minutes: avg,
    by_village: byVillage,
    delay,
    generated_at: new Date().toISOString(),
  };
}
