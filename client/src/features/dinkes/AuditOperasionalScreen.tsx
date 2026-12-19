import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Filter, RefreshCw, ShieldCheck } from "lucide-react";
import {
  AUDIT_ACTIONS,
  type AuditLogSummary,
} from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { SyncConflictsScreen } from "./SyncConflictsScreen";

interface Filters {
  actorUserId: string;
  action: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = { actorUserId: "", action: "", from: "", to: "" };

function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * DINKES: tab Audit Log (append-only) dan Konflik Sinkronisasi.
 * Tetap 3 navigasi utama per peran; konflik adalah tab di dalam layar ini.
 */
export function AuditOperasionalScreen() {
  const [tab, setTab] = useState<"audit" | "conflicts">("audit");
  const base = "min-h-11 rounded-lg px-3 py-2 text-sm font-semibold";
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="tablist" aria-label="Audit dan konflik">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "audit"}
          onClick={() => setTab("audit")}
          className={`${base} ${
            tab === "audit"
              ? "bg-teal-700 text-white"
              : "border border-slate-300 text-slate-600 hover:bg-slate-50"
          }`}
        >
          Audit Log
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "conflicts"}
          onClick={() => setTab("conflicts")}
          className={`${base} ${
            tab === "conflicts"
              ? "bg-teal-700 text-white"
              : "border border-slate-300 text-slate-600 hover:bg-slate-50"
          }`}
        >
          Konflik Sinkronisasi
        </button>
      </div>
      {tab === "audit" ? <AuditLogPanel /> : <SyncConflictsScreen />}
    </div>
  );
}

/**
 * Audit log read-only (US-DNK-05) dengan paginasi kursor dan filter
 * aktor/aksi/rentang waktu. Tidak ada tombol ubah/hapus: audit append-only.
 */
function AuditLogPanel() {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [rows, setRows] = useState<AuditLogSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (filters: Filters, cursor?: string, append = false) => {
      setLoading(true);
      setError(null);
      try {
        const query = new URLSearchParams({ limit: "20" });
        if (filters.actorUserId.trim()) {
          query.set("actor_user_id", filters.actorUserId.trim());
        }
        if (filters.action) query.set("action", filters.action);
        const from = toIso(filters.from);
        const to = toIso(filters.to);
        if (from) query.set("from", from);
        if (to) query.set("to", to);
        if (cursor) query.set("cursor", cursor);
        const page = await authClient.requestPage<AuditLogSummary>(
          `/audit-logs?${query.toString()}`,
        );
        setRows((prev) => (append ? [...prev, ...page.data] : page.data));
        setNextCursor(page.pagination.nextCursor);
      } catch (err) {
        setError(pesanGalat(err));
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load(EMPTY_FILTERS);
  }, [load]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied(draft);
    void load(draft);
  }

  return (
    <section className="rounded-2xl border border-teal-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
          <ShieldCheck aria-hidden size={22} />
        </span>
        <div className="mr-auto">
          <h2 className="text-lg font-semibold text-slate-900">Audit Log</h2>
          <p className="text-sm text-slate-500">
            Read-only, append-only. Hanya DINKES; paginasi kursor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(applied)}
          className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      </div>

      <form
        className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={onSubmit}
      >
        <label className="block text-xs font-medium text-slate-600">
          Aktor (user id)
          <input
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            placeholder="UUID pengguna"
            value={draft.actorUserId}
            onChange={(e) => setDraft({ ...draft, actorUserId: e.target.value })}
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Aksi
          <select
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          >
            <option value="">Semua aksi</option>
            {AUDIT_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Dari
          <input
            type="datetime-local"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Sampai
          <input
            type="datetime-local"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Filter aria-hidden size={16} />
            Terapkan filter
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(EMPTY_FILTERS);
              setApplied(EMPTY_FILTERS);
              void load(EMPTY_FILTERS);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-white"
          >
            Reset
          </button>
        </div>
      </form>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Waktu server</th>
              <th className="py-2 pr-3">Aksi</th>
              <th className="py-2 pr-3">Aktor</th>
              <th className="py-2 pr-3">Entitas</th>
              <th className="py-2">Metadata</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-100 align-top">
                <td className="py-2 pr-3 text-xs text-slate-500">
                  {new Date(row.received_at_server).toLocaleString("id-ID")}
                </td>
                <td className="py-2 pr-3 font-medium text-slate-800">{row.action}</td>
                <td className="py-2 pr-3 text-xs text-slate-600">
                  {row.actor_role ?? "—"}
                  <br />
                  <span className="font-mono">
                    {row.actor_user_id ? `${row.actor_user_id.slice(0, 8)}…` : "—"}
                  </span>
                </td>
                <td className="py-2 pr-3 text-xs text-slate-600">
                  {row.entity_type}
                  {row.entity_id ? (
                    <>
                      <br />
                      <span className="font-mono">{row.entity_id.slice(0, 12)}…</span>
                    </>
                  ) : null}
                </td>
                <td className="py-2 text-xs text-slate-500">
                  {row.metadata ? (
                    <details>
                      <summary className="cursor-pointer">Lihat</summary>
                      <pre className="mt-1 max-w-xs overflow-x-auto rounded bg-slate-50 p-2">
                        {JSON.stringify(row.metadata, null, 2)}
                      </pre>
                    </details>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                  Tidak ada entri audit pada filter ini.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center gap-3">
        {loading ? <p className="text-sm text-slate-500">Memuat…</p> : null}
        {nextCursor ? (
          <button
            type="button"
            onClick={() => void load(applied, nextCursor, true)}
            disabled={loading}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          >
            Muat berikutnya
          </button>
        ) : null}
      </div>
    </section>
  );
}
