// Kerangka uji beban k6 (stub Iterasi 1) — hanya memukul /health.
// Jalankan: k6 run tests/load/referrals.k6.js  (BASE_URL dapat dioverride)
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 20 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<800"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000/api/v1";

export default function () {
  const res = http.get(`${BASE_URL}/health`);
  check(res, {
    "status 200": (r) => r.status === 200,
    "status OK": (r) => r.json("status") === "OK",
  });
  sleep(1);
}
