import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  RefreshCw,
  Search,
  ShieldOff,
  Smartphone,
  Trash2,
} from "lucide-react";
import type { AdminDeviceSummary } from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";

type ActionKind = "revoke" | "wipe";

interface PendingAction {
  kind: ActionKind;
  device: AdminDeviceSummary;
}

const STATUS_LABEL: Record<AdminDeviceSummary["status"], string> = {
  ACTIVE: "Aktif",
  REVOKED: "Dicabut",
  WIPE_PENDING: "Menunggu wipe",
  WIPED: "Sudah dihapus",
};

function formatWaktu(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("id-ID");
}

/**
 * Panel manajemen perangkat DINKES (US-DNK-05). Aksi destruktif memakai
 * konfirmasi ganda. RBAC server tetap menolak non-DINKES (403 + audit).
 */
export function AdminDevicesScreen() {
  const [devices, setDevices] = useState<AdminDeviceSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [reason, setReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = useCallback(async (cursor?: string, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "20" });
      if (cursor) query.set("cursor", cursor);
      const page = await authClient.requestPage<AdminDeviceSummary>(
        `/admin/devices?${query.toString()}`,
      );
      setDevices((prev) => (append ? [...prev, ...page.data] : page.data));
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

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return devices;
    return devices.filter((device) =>
      [device.username, device.device_id, device.role, device.status]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [devices, search]);

  function openAction(kind: ActionKind, device: AdminDeviceSummary) {
    setPending({ kind, device });
    setConfirmChecked(false);
    setConfirmText("");
    setReason("");
    setActionMessage(null);
  }

  function closeAction() {
    setPending(null);
    setConfirmChecked(false);
    setConfirmText("");
    setReason("");
  }

  async function runAction() {
    if (!pending) return;
    setActionBusy(true);
    setError(null);
    try {
      if (pending.kind === "revoke") {
        await authClient.request(
          `/admin/devices/${pending.device.device_id}/revoke`,
          {
            method: "POST",
            body: {
              device_id: pending.device.device_id,
              ...(reason.trim() ? { reason: reason.trim() } : {}),
            },
          },
        );
        setActionMessage("Perangkat dicabut dan seluruh sesinya dihentikan.");
      } else {
        await authClient.request(
          `/admin/devices/${pending.device.device_id}/wipe`,
          { method: "POST", body: {} },
        );
        setActionMessage(
          "Remote wipe diminta. Perangkat akan menghapus data lokal saat online.",
        );
      }
      closeAction();
      await load();
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setActionBusy(false);
    }
  }

  const wipeConfirmValid =
    pending?.kind !== "wipe" || confirmText.trim().toUpperCase() === "HAPUS";

  return (
    <section className="rounded-2xl border border-teal-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
          <Smartphone aria-hidden size={22} />
        </span>
        <div className="mr-auto">
          <h2 className="text-lg font-semibold text-slate-900">Manajemen Perangkat</h2>
          <p className="text-sm text-slate-500">
            Hanya DINKES. Pencarian berlaku pada halaman yang sudah dimuat.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      </div>

      <label className="mt-4 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2">
        <Search aria-hidden size={16} className="text-slate-400" />
        <input
          className="w-full text-sm outline-none"
          placeholder="Cari username, device id, peran, status…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}
      {actionMessage ? (
        <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
          {actionMessage}
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Pengguna</th>
              <th className="py-2 pr-3">Perangkat</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Terakhir aktif</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((device) => (
              <tr key={device.device_id} className="border-b border-slate-100">
                <td className="py-2 pr-3">
                  <p className="font-medium text-slate-800">{device.username}</p>
                  <p className="text-xs text-slate-500">{device.role}</p>
                </td>
                <td className="py-2 pr-3 font-mono text-xs text-slate-600">
                  {device.device_id.slice(0, 13)}…
                </td>
                <td className="py-2 pr-3">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    {STATUS_LABEL[device.status]}
                  </span>
                </td>
                <td className="py-2 pr-3 text-xs text-slate-500">
                  {formatWaktu(device.last_seen_at)}
                </td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => openAction("revoke", device)}
                      className="flex items-center gap-1 rounded border border-amber-300 px-2 py-1 text-xs text-amber-800 hover:bg-amber-50"
                    >
                      <ShieldOff aria-hidden size={14} />
                      Revoke
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction("wipe", device)}
                      className="flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 aria-hidden size={14} />
                      Remote Wipe
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && !loading ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                  Tidak ada perangkat pada filter ini.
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
            onClick={() => void load(nextCursor, true)}
            disabled={loading}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          >
            Muat berikutnya
          </button>
        ) : null}
      </div>

      {pending ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi aksi perangkat"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 px-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center gap-2 text-rose-700">
              <AlertTriangle aria-hidden size={20} />
              <h3 className="font-semibold">
                {pending.kind === "wipe"
                  ? "Konfirmasi Remote Wipe"
                  : "Konfirmasi Cabut Perangkat"}
              </h3>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Perangkat milik <strong>{pending.device.username}</strong> (
              <span className="font-mono text-xs">{pending.device.device_id}</span>)
              akan {pending.kind === "wipe" ? "menghapus seluruh data lokal" : "dicabut dan logout"}.
              Tindakan ini tidak dapat dibatalkan.
            </p>

            {pending.kind === "revoke" ? (
              <label className="mt-3 block text-sm text-slate-700">
                Alasan (opsional)
                <input
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                />
              </label>
            ) : (
              <label className="mt-3 block text-sm text-slate-700">
                Ketik <strong>HAPUS</strong> untuk mengonfirmasi
                <input
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                />
              </label>
            )}

            <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
              />
              Saya memahami tindakan ini menghentikan sesi perangkat dan
              tercatat di audit.
            </label>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeAction}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void runAction()}
                disabled={!confirmChecked || !wipeConfirmValid || actionBusy}
                className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {actionBusy ? "Memproses…" : "Ya, lanjutkan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
