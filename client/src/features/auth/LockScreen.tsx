import { useState, type FormEvent } from "react";
import { LockKeyhole, LogOut, Unlock } from "lucide-react";
import { useAuth } from "../../lib/authStore";
import { pesanGalat } from "../../lib/pesan";
import { LogoutConfirmDialog } from "./LogoutConfirmDialog";

/**
 * Overlay kunci sesi setelah idle 15 menit. Access token sudah dibuang
 * dari memory; membuka kunci mewajibkan password (dan MFA bila server
 * mewajibkannya). Draf klinis di Dexie tidak disentuh.
 */
export function LockScreen() {
  const { user, unlock, requestLogout } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await unlock(password);
      setPassword("");
    } catch (err) {
      setError(pesanGalat(err, "login"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sesi terkunci"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 px-4"
    >
      <section className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-amber-50 p-2 text-amber-700">
            <LockKeyhole aria-hidden size={24} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sesi terkunci</h1>
            <p className="text-sm text-slate-500">
              Tidak ada aktivitas selama 15 menit. Masukkan password
              {user ? ` untuk ${user.username}` : ""} untuk melanjutkan.
            </p>
          </div>
        </div>

        <form className="mt-5 space-y-4" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
            />
          </label>

          {error ? (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <Unlock aria-hidden size={18} />
            {busy ? "Membuka…" : "Buka kunci"}
          </button>
          <button
            type="button"
            onClick={() => void requestLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            <LogOut aria-hidden size={16} />
            Keluar sepenuhnya
          </button>
        </form>
      </section>
      <LogoutConfirmDialog />
    </div>
  );
}
