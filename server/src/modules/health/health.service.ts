import { checkDatabase } from "./health.repository.js";

export interface HealthStatus {
  status: "OK";
  database: boolean;
  timestamp: string;
}

export async function getHealthStatus(): Promise<HealthStatus> {
  return {
    status: "OK",
    database: await checkDatabase(),
    timestamp: new Date().toISOString(),
  };
}
