import { CheckCircle2, ShieldAlert } from "lucide-react";
import { useAuth } from "../../lib/authStore";

/**
 * Recovery codes hanya ada di state memory setelah verifikasi enrollment
 * selesai; hilang saat halaman ditutup dan tidak pernah dipersistenkan.
 */
export function RecoveryCodesPanel() {
  const { recoveryCodes, confirmRecoveryCodes } = useAuth();

  if (!recoveryCodes) return null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-teal-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
            <ShieldAlert aria-hidden size={24} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-teal-800">Recovery codes</h1>
            <p className="text-sm text-slate-500">
              Simpan di tempat aman. Setiap kode hanya bisa dipakai sekali.
            </p>
          </div>
        </div>

        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Ditampilkan SEKALI saja. Setelah menekan tombol di bawah, kode tidak
          dapat dilihat lagi dari aplikasi.
        </p>

        <ul
          data-testid="recovery-codes"
          className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm"
        >
          {recoveryCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>

        <button
          type="button"
          onClick={confirmRecoveryCodes}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800"
        >
          <CheckCircle2 aria-hidden size={18} />
          Sudah saya simpan
        </button>
      </section>
    </main>
  );
}
