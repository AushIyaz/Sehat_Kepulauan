import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import {
  SYNC_RESOLUTION_STRATEGIES,
  type SyncConflictSummary,
  type SyncResolutionStrategy,
} from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { Card, EmptyState, ErrorAlert, LoadingLine, Modal } from "../../components/ui";

const STRATEGY_LABEL: Record<SyncResolutionStrategy, string> = {
  KEEP_SERVER: "Pertahankan data server",
  ACCEPT_CLIENT: "Terima field aman dari klien",
  FIELD_MERGE: "Gabungkan field terpilih",
};

/**
 * UI konflik DINKES: hanya metadata aman (tipe, entitas, status, NAMA field).
 * Tidak pernah menampilkan NIK/kontak/teks klinis mentah.
 */
export function SyncConflictsScreen() {
  const [rows, setRows] = useState<SyncConflictSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<SyncConflictSummary | null>(null);
  const [strategy, setStrategy] = useState<SyncResolutionStrategy>("KEEP_SERVER");
  const [mergeFields, setMergeFields] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (cursor?: string, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "20" });
      if (cursor) query.set("cursor", cursor);
      const page = await authClient.requestPage<SyncConflictSummary>(
        `/sync/conflicts?${query.toString()}`,
      );
      setRows((prev) => (append ? [...prev, ...page.data] : page.data));
      setNextCursor(page.pagination.nextCursor);
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openResolve(row: SyncConflictSummary) {
    setSelected(row);
    setStrategy("KEEP_SERVER");
    setMergeFields([]);
    setNote("");
    setError(null);
  }

  async function submitResolve() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await authClient.request(`/sync/conflicts/${selected.id}/resolve`, {
        method: "POST",
        body: {
          strategy,
          ...(strategy === "FIELD_MERGE" ? { fields: mergeFields } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          decision_at_device: new Date().toISOString(),
        },
      });
      setMessage(`Konflik diselesaikan dengan strategi ${STRATEGY_LABEL[strategy]}.`);
      setSelected(null);
      await load();
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Konflik Sinkronisasi"
      description="Hanya DINKES · metadata aman tanpa payload mentah."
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
      {message ? (
        <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
          {message}
        </p>
      ) : null}

      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
            <div className="mr-auto min-w-0">
              <p className="font-medium text-slate-800">
                {row.conflict_type} · {row.entity_type}
              </p>
              <p className="font-mono text-xs text-slate-500">
                {row.entity_id ? `${row.entity_id.slice(0, 8)}…` : "tanpa entitas"} ·{" "}
                {new Date(row.received_at_server).toLocaleString("id-ID")}
              </p>
              {row.fields.length > 0 ? (
                <p className="mt-1 flex flex-wrap gap-1">
                  {row.fields.map((field) => (
                    <span
                      key={field}
                      className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600"
                    >
                      {field}
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                row.resolution_status === "TERBUKA"
                  ? "bg-rose-100 text-rose-700"
                  : "bg-teal-50 text-teal-700"
              }`}
            >
              {row.resolution_status}
              {row.resolution_strategy ? ` · ${row.resolution_strategy}` : ""}
            </span>
            {row.resolution_status === "TERBUKA" ? (
              <button
                type="button"
                onClick={() => openResolve(row)}
                className="min-h-11 rounded-lg border border-teal-300 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
              >
                Tinjau &amp; Selesaikan
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length === 0 && !loading ? (
        <div className="mt-3">
          <EmptyState message="Tidak ada konflik sinkronisasi." />
        </div>
      ) : null}
      <div className="mt-3 flex items-center gap-3">
        {loading ? <LoadingLine /> : null}
        {nextCursor ? (
          <button
            type="button"
            onClick={() => void load(nextCursor, true)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            Muat berikutnya
          </button>
        ) : null}
      </div>

      {selected ? (
        <Modal title="Selesaikan Konflik" onClose={() => setSelected(null)}>
          <div className="space-y-3">
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <ShieldAlert aria-hidden size={16} className="mr-1 inline" />
              Hanya field aman non-redaksi yang dapat diterapkan. Status rujukan
              tidak pernah dimundurkan.
            </p>
            <label className="block text-sm font-medium text-slate-700">
              Strategi
              <select
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={strategy}
                onChange={(e) =>
                  setStrategy(e.target.value as SyncResolutionStrategy)
                }
              >
                {SYNC_RESOLUTION_STRATEGIES.map((code) => (
                  <option key={code} value={code}>
                    {STRATEGY_LABEL[code]}
                  </option>
                ))}
              </select>
            </label>
            {strategy === "FIELD_MERGE" ? (
              <fieldset className="text-sm">
                <legend className="font-medium text-slate-700">
                  Field dari sisi klien
                </legend>
                {selected.fields.length === 0 ? (
                  <p className="text-xs text-slate-500">Tidak ada field berbeda.</p>
                ) : (
                  selected.fields.map((field) => (
                    <label key={field} className="mt-1 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={mergeFields.includes(field)}
                        onChange={(e) =>
                          setMergeFields((prev) =>
                            e.target.checked
                              ? [...prev, field]
                              : prev.filter((item) => item !== field),
                          )
                        }
                      />
                      <span className="font-mono text-xs">{field}</span>
                    </label>
                  ))
                )}
              </fieldset>
            ) : null}
            <label className="block text-sm font-medium text-slate-700">
              Catatan (opsional)
              <input
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  (strategy === "FIELD_MERGE" && mergeFields.length === 0)
                }
                onClick={() => void submitResolve()}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busy ? "Menyimpan…" : "Simpan Keputusan"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
