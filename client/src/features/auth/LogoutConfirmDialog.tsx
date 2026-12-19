import { AlertTriangle } from "lucide-react";
import { Modal } from "../../components/ui";
import { useAuth } from "../../lib/authStore";

/**
 * Konfirmasi logout manual bila `sync_queue` masih berisi item
 * PENDING/FAILED/SYNCING — mencegah antrean offline hilang tak sengaja.
 * Remote wipe (DEVICE_REVOKED) tidak memakai konfirmasi ini.
 */
export function LogoutConfirmDialog() {
  const {
    logoutConfirmOpen,
    pendingQueueCount,
    confirmLogout,
    cancelLogout,
  } = useAuth();
  if (!logoutConfirmOpen) return null;

  return (
    <Modal title="Antrean belum terkirim" onClose={cancelLogout}>
      <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <AlertTriangle aria-hidden size={18} className="mt-0.5 shrink-0" />
        Ada <strong>{pendingQueueCount} item</strong> di antrean lokal
        (PENDING/FAILED/SYNCING). Keluar akan menghapus antrean dan seluruh data
        lokal perangkat ini; item yang belum terkirim tidak dapat dipulihkan.
      </p>
      <p className="mt-2 text-sm text-slate-600">
        Sinkronkan dulu bila jaringan tersedia, atau tetap keluar untuk membuang
        data lokal.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={cancelLogout}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={() => void confirmLogout()}
          className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800"
        >
          Tetap keluar &amp; hapus data
        </button>
      </div>
    </Modal>
  );
}
