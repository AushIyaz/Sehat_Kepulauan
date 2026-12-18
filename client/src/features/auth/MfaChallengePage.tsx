import { useState, type FormEvent } from "react";
import { KeyRound, ShieldQuestion } from "lucide-react";
import { useAuth } from "../../lib/authStore";
import { pesanGalat } from "../../lib/pesan";

/**
 * Challenge MFA: TOTP 6 digit ATAU satu recovery code sekali pakai.
 * Token challenge hanya ada di memory dan tidak pernah dipersistenkan.
 */
export function MfaChallengePage() {
  const { verifyMfa, cancelMfa } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await verifyMfa(code.trim());
      setCode("");
    } catch (err) {
      setError(pesanGalat(err, "mfa"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-teal-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
            <ShieldQuestion aria-hidden size={24} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-teal-800">Verifikasi MFA</h1>
            <p className="text-sm text-slate-500">
              Masukkan kode 6 digit dari aplikasi authenticator.
            </p>
          </div>
        </div>

        <form className="mt-6 space-y-4" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Kode TOTP atau recovery code
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono tracking-widest"
              inputMode="text"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              minLength={6}
              maxLength={64}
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
            <KeyRound aria-hidden size={18} />
            {busy ? "Memverifikasi…" : "Verifikasi"}
          </button>
          <button
            type="button"
            onClick={cancelMfa}
            className="w-full rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Batal dan kembali ke login
          </button>
        </form>
      </section>
    </main>
  );
}
