import { useState } from "react";
import { FileUp, FolderUp, ShieldAlert } from "lucide-react";
import type { MigrationDryRunResponse } from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { Card, ErrorAlert, LoadingLine } from "../../components/ui";

export const SAMPLE_MIGRATION_CSV = `referral_code,from_facility_code,to_facility_code,urgency,age_years,sex,icd10_code,status,weather_code,decision_at_device
REF-DEMO-0001,PKM-MLK-01,RSU-MLK-01,MENDESAK,54,P,A09.9,SENT,NORMAL,2026-01-02T08:00:00+09:00
REF-DEMO-0002,PKM-MLK-02,RSU-MLK-01,RUTIN,31,P,J18.9,SENT,HIGH_WAVE_BMKG,2026-01-03T09:00:00+09:00
REF-DEMO-0003,PKM-TIDAK-ADA,RSU-MLK-01,RUTIN,7,L,ZZ99.9,SENT,NORMAL,bukan-tanggal
`;

/**
 * F10 impor data historis: dry-run tervalidasi + commit yang SELALU ditolak
 * BR-08 selama DPIA_APPROVED=false. Tidak ada PII yang ditampilkan.
 */
export function MigrasiF10Screen() {
  const [csv, setCsv] = useState(SAMPLE_MIGRATION_CSV);
  const [result, setResult] = useState<MigrationDryRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"dry" | "commit" | null>(null);

  async function dryRun() {
    setBusy("dry");
    setError(null);
    setCommitError(null);
    try {
      const res = await authClient.request<MigrationDryRunResponse>(
        "/migrations/dry-run",
        { method: "POST", body: { csv, period_months: 12 } },
      );
      setResult(res);
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    setBusy("commit");
    setCommitError(null);
    try {
      await authClient.request("/migrations/commit", {
        method: "POST",
        body: result?.batch_code ? { batch_code: result.batch_code } : {},
      });
    } catch (err) {
      setCommitError(pesanGalat(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card
      title="Impor Data Historis (F10)"
      description="Dry-run 12 bulan; commit terkunci keras oleh BR-08."
      action={
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
          DPIA_APPROVED: false
        </span>
      }
    >
      <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <ShieldAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
        Dry-run hanya memvalidasi dan menyimpan metadata. Commit impor DIBLOKIR
        selama DPIA belum disahkan (keputusan tetap dipertahankan).
      </p>

      <label className="mt-3 block text-sm font-medium text-slate-700">
        Berkas CSV (opsional)
        <input
          type="file"
          accept=".csv,text/csv"
          className="mt-1 block w-full text-sm"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) setCsv(await file.text());
          }}
        />
      </label>
      <label className="mt-2 block text-sm font-medium text-slate-700">
        CSV rujukan historis
        <textarea
          data-testid="migration-csv"
          className="mt-1 block min-h-40 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
        />
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setCsv(SAMPLE_MIGRATION_CSV);
            setResult(null);
          }}
          className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
        >
          Muat Contoh CSV
        </button>
        <button
          type="button"
          onClick={() => void dryRun()}
          disabled={busy !== null}
          className="flex min-h-11 items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          <FileUp aria-hidden size={16} />
          {busy === "dry" ? "Memvalidasi…" : "Validasi Dry-run"}
        </button>
        <button
          type="button"
          onClick={() => void commit()}
          disabled={busy !== null}
          className="flex min-h-11 items-center gap-2 rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
        >
          <FolderUp aria-hidden size={16} />
          {busy === "commit" ? "Memproses…" : "Commit Impor"}
        </button>
      </div>

      <ErrorAlert message={error} />
      {commitError ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-rose-100 px-3 py-2 text-sm font-semibold text-rose-800"
        >
          BR-08: {commitError}
        </p>
      ) : null}
      {busy ? <LoadingLine /> : null}

      {result ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-lg bg-slate-100 px-3 py-1">
              Batch: <strong>{result.batch_code}</strong>
            </span>
            <span className="rounded-lg bg-slate-100 px-3 py-1">
              Total: <strong>{result.total_rows}</strong>
            </span>
            <span className="rounded-lg bg-teal-50 px-3 py-1 text-teal-800">
              Valid: <strong>{result.valid_rows}</strong>
            </span>
            <span className="rounded-lg bg-rose-50 px-3 py-1 text-rose-800">
              Anomali: <strong>{result.anomalies.length}</strong>
            </span>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">
              Anomali
            </p>
            {result.anomalies.length === 0 ? (
              <p className="text-sm text-teal-700">Tidak ada anomali.</p>
            ) : (
              <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm">
                {result.anomalies.map((anomaly, index) => (
                  <li key={`${anomaly.row}-${anomaly.field}-${index}`} className="text-rose-700">
                    Baris {anomaly.row} · <code>{anomaly.field}</code> ·{" "}
                    {anomaly.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">
              Sampel audit acak ({result.sample.length})
            </p>
            <div className="mt-1 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b text-slate-500">
                  <tr>
                    <th className="py-1 pr-2">Baris</th>
                    <th className="py-1 pr-2">Rujukan</th>
                    <th className="py-1 pr-2">Dari</th>
                    <th className="py-1 pr-2">Tujuan</th>
                    <th className="py-1 pr-2">Urgensi</th>
                    <th className="py-1 pr-2">ICD-10</th>
                    <th className="py-1">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.sample.map((row) => (
                    <tr key={row.row} className="border-b border-slate-100">
                      <td className="py-1 pr-2">{row.row}</td>
                      <td className="py-1 pr-2">{row.referral_code ?? "—"}</td>
                      <td className="py-1 pr-2">{row.from_facility_code ?? "—"}</td>
                      <td className="py-1 pr-2">{row.to_facility_code ?? "—"}</td>
                      <td className="py-1 pr-2">{row.urgency ?? "—"}</td>
                      <td className="py-1 pr-2">{row.icd10_code ?? "—"}</td>
                      <td className="py-1">{row.status ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
