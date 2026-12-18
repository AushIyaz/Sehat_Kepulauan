# Tests — kerangka awal

| Folder | Alat | Status |
| --- | --- | --- |
| `e2e/` | Playwright | Skeleton: config + satu smoke spec bertanda `fixme` hingga alur UI Iterasi 1 jadi |
| `load/` | k6 | Skeleton skenario di `referrals.k6.js` terhadap `/health` |

Uji unit/integrasi per workspace berjalan via `npm test` dari root
(shared Vitest, client Vitest + Testing Library, server Vitest + supertest).

Contoh menjalankan e2e/load (setelah dependensi/tool terpasang lokal):

```bash
cd tests/e2e && npm install && npx playwright test
k6 run tests/load/referrals.k6.js
```

Semua data uji wajib sintetis (BR-08).
