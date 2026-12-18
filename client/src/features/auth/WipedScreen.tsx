import { CheckCircle2, ShieldAlert } from "lucide-react";
import { useAuth } from "../../lib/authStore";

/** Layar konfirmasi setelah wipe lokal: perangkat dihapus & sudah logout. */
export function WipedScreen() {
  const { wipeResult } = useAuth();
  const ack = wipeResult?.acknowledged ?? "skipped";
  const complete = wipeResult?.localDataDeleted ?? false;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-teal-100 bg-white p-6 text-center shadow-sm">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 text-teal-700">
          {complete ? (
            <CheckCircle2 aria-hidden size={30} />
          ) : (
            <ShieldAlert aria-hidden size={30} />
          )}
        </span>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          {complete ? "Data perangkat telah dihapus" : "Wipe lokal belum tuntas"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Sesi Anda telah diakhiri. Data lokal (IndexedDB/Dexie, token, dan
          cache sesi) {complete ? "sudah dibersihkan" : "belum sepenuhnya terhapus"}.
          Perangkat ini tidak dapat dipakai lagi tanpa login baru dan
          persetujuan DINKES.
        </p>
        <p className="mt-3 text-xs text-slate-500">
          Konfirmasi ke server:{" "}
          {ack === "sent"
            ? "WIPE_ACKED tercatat."
            : ack === "failed"
              ? "belum terkirim (offline) — hubungi DINKES."
              : "tidak diperlukan."}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 w-full rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800"
        >
          Muat ulang aplikasi
        </button>
      </section>
    </main>
  );
}
