import { useEffect, useState } from "react";
import { BarChart3, Download, FileJson, RefreshCw, Upload } from "lucide-react";
import type { MovDashboard } from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { Card, ErrorAlert, LoadingLine } from "../../components/ui";
import { MigrasiF10Screen } from "./MigrasiF10Screen";
import { SyncConflictsScreen } from "./SyncConflictsScreen";

function Bar({
  label,
  value,
  max,
  tone = "bg-teal-600",
}: {
  label: string;
  value: number;
  max: number;
  tone?: string;
}) {
  const width = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600">
        <span>{label}</span>
        <span className="font-semibold">{value}</span>
      </div>
      <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
        <div className={`h-2 rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** F9 Dasbor MOV + ekspor F11 + tab impor F10 (3 navigasi utama tetap). */
export function DashboardWilayahScreen() {
  const [tab, setTab] = useState<"mov" | "import" | "conflicts">("mov");
  const [data, setData] = useState<MovDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<"csv" | "fhir" | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  async function load(): Promise<void> {
    setError(null);
    try {
      setData(await authClient.request<MovDashboard>("/dashboard/mov"));
    } catch (err) {
      setError(pesanGalat(err));
    }
  }

  useEffect(() => {
    let cancelled = false;
    authClient
      .request<MovDashboard>("/dashboard/mov")
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(pesanGalat(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function downloadCsv() {
    setExportBusy("csv");
    setExportError(null);
    setExportMessage(null);
    try {
      const { blob } = await authClient.requestBlob("/exports/referrals.csv");
      triggerDownload(blob, "referrals-export.csv");
      setExportMessage("CSV berhasil diunduh (PII disamarkan).");
    } catch (err) {
      setExportError(pesanGalat(err));
    } finally {
      setExportBusy(null);
    }
  }

  async function downloadFhir() {
    setExportBusy("fhir");
    setExportError(null);
    setExportMessage(null);
    try {
      const bundle = await authClient.request<unknown>("/fhir/Bundle");
      triggerDownload(
        new Blob([JSON.stringify(bundle, null, 2)], {
          type: "application/fhir+json",
        }),
        "fhir-bundle.json",
      );
      setExportMessage("FHIR Bundle berhasil diunduh (PII disamarkan).");
    } catch (err) {
      setExportError(pesanGalat(err));
    } finally {
      setExportBusy(null);
    }
  }

  const base = "min-h-11 rounded-lg px-3 py-2 text-sm font-semibold";
  const tabClass = (active: boolean) =>
    `${base} ${
      active
        ? "bg-teal-700 text-white"
        : "border border-slate-300 text-slate-600 hover:bg-slate-50"
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Dasbor DINKES">
        <button type="button" role="tab" aria-selected={tab === "mov"} onClick={() => setTab("mov")} className={tabClass(tab === "mov")}>
          Dasbor MOV
        </button>
        <button type="button" role="tab" aria-selected={tab === "conflicts"} onClick={() => setTab("conflicts")} className={tabClass(tab === "conflicts")}>
          Konflik Sinkronisasi
        </button>
        <button type="button" role="tab" aria-selected={tab === "import"} onClick={() => setTab("import")} className={tabClass(tab === "import")}>
          Impor Data (F10)
        </button>
      </div>

      {tab === "import" ? <MigrasiF10Screen /> : null}
      {tab === "conflicts" ? <SyncConflictsScreen /> : null}

      {tab === "mov" ? (
        <>
          <Card
            title="Dasbor MOV"
            description="Indikator rujukan agregat wilayah (read-only, tanpa PII)."
            action={
              <button
                type="button"
                onClick={() => void load()}
                className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw aria-hidden size={16} />
                Muat ulang
              </button>
            }
          >
            <ErrorAlert message={error} />
            {data ? (
              <div className="mt-3 space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl bg-teal-50 p-3">
                    <p className="text-xs text-teal-700">Total rujukan</p>
                    <p className="text-2xl font-bold text-teal-900">
                      {data.total_referrals}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50 p-3">
                    <p className="text-xs text-sky-700">Rata-rata respons</p>
                    <p className="text-2xl font-bold text-sky-900">
                      {data.avg_response_minutes ?? "—"}
                      <span className="ml-1 text-xs font-normal">menit</span>
                    </p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-3">
                    <p className="text-xs text-amber-700">Update cuaca</p>
                    <p className="text-2xl font-bold text-amber-900">
                      {data.delay.weather_updates}
                    </p>
                  </div>
                  <div className="rounded-xl bg-rose-50 p-3">
                    <p className="text-xs text-rose-700">Update operasional</p>
                    <p className="text-2xl font-bold text-rose-900">
                      {data.delay.operational_updates}
                    </p>
                  </div>
                </div>

                <section className="rounded-xl border border-slate-200 p-3">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <BarChart3 aria-hidden size={16} />
                    Keterlambatan: cuaca vs operasional
                  </h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
                      <p className="text-xs">Cuaca (HIGH_WAVE_BMKG/ekstrem)</p>
                      <p className="text-lg font-bold">
                        {data.delay.weather_updates} kejadian
                      </p>
                      <p className="text-xs">
                        {data.delay.weather_delay_minutes} menit terlambat ·
                        Dipisah dari keterlambatan operasional
                      </p>
                    </div>
                    <div className="rounded-lg bg-rose-50 p-2 text-sm text-rose-900">
                      <p className="text-xs">Operasional</p>
                      <p className="text-lg font-bold">
                        {data.delay.operational_delay_minutes} menit terlambat
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {Object.entries(data.delay.by_weather_code).map(([code, count]) => (
                      <span key={code} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                        {code}: {count}
                      </span>
                    ))}
                  </div>
                </section>

                <div className="grid gap-4 lg:grid-cols-2">
                  <section className="rounded-xl border border-slate-200 p-3">
                    <h3 className="text-sm font-semibold text-slate-800">
                      Distribusi status
                    </h3>
                    <div className="mt-2 space-y-2">
                      {data.by_status.map((row) => (
                        <Bar
                          key={row.status}
                          label={row.status}
                          value={row.count}
                          max={Math.max(...data.by_status.map((r) => r.count), 1)}
                        />
                      ))}
                    </div>
                  </section>
                  <section className="rounded-xl border border-slate-200 p-3">
                    <h3 className="text-sm font-semibold text-slate-800">
                      Distribusi per desa
                    </h3>
                    <div className="mt-2 space-y-2">
                      {data.by_village.slice(0, 10).map((row, index) => (
                        <Bar
                          key={`${row.village_code ?? "tanpa-desa"}-${index}`}
                          label={row.village_name ?? row.village_code ?? "Tanpa desa"}
                          value={row.count}
                          max={Math.max(...data.by_village.map((r) => r.count), 1)}
                          tone="bg-sky-600"
                        />
                      ))}
                    </div>
                  </section>
                </div>
                <p className="text-xs text-slate-400">
                  Dibuat: {new Date(data.generated_at).toLocaleString("id-ID")}
                </p>
              </div>
            ) : (
              <LoadingLine />
            )}
          </Card>

          <Card
            title="Ekspor Data (F11)"
            description="CSV terstruktur & FHIR Bundle minimal untuk DINKES."
          >
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void downloadCsv()}
                disabled={exportBusy !== null}
                className="flex min-h-11 items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <Download aria-hidden size={16} />
                {exportBusy === "csv" ? "Mengunduh…" : "Unduh CSV"}
              </button>
              <button
                type="button"
                onClick={() => void downloadFhir()}
                disabled={exportBusy !== null}
                className="flex min-h-11 items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
              >
                <FileJson aria-hidden size={16} />
                {exportBusy === "fhir" ? "Mengunduh…" : "Unduh FHIR Bundle (JSON)"}
              </button>
            </div>
            {exportMessage ? (
              <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
                {exportMessage}
              </p>
            ) : null}
            <ErrorAlert message={exportError} />
            <p className="mt-2 flex items-center gap-1 text-xs text-slate-500">
              <Upload aria-hidden size={12} />
              Pra-DPIA: PII disamarkan (pseudonim; tanpa NIK, kontak, atau nama pasien).
            </p>
          </Card>
        </>
      ) : null}
    </div>
  );
}
