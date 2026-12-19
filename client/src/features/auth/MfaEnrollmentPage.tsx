import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, QrCode, ShieldAlert } from "lucide-react";
import { useAuth } from "../../lib/authStore";
import { pesanGalat } from "../../lib/pesan";

/**
 * Enrollment TOTP. Secret/URI hanya ditampilkan sekali dari respons server
 * dan TIDAK pernah disimpan ke localStorage/IndexedDB.
 * QR belum tersedia (tidak ada library QR terpasang) — secret Base32 manual.
 */
export function MfaEnrollmentPage() {
  const { enrollment, enrollMfa, verifyMfa, cancelMfa } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requested = useRef(false);

  useEffect(() => {
    if (requested.current || enrollment) return;
    requested.current = true;
    enrollMfa().catch((err: unknown) => setError(pesanGalat(err, "mfa")));
  }, [enrollment, enrollMfa]);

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
      <section className="w-full max-w-lg rounded-2xl border border-teal-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
            <QrCode aria-hidden size={24} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-teal-800">Aktifkan MFA</h1>
            <p className="text-sm text-slate-500">
              Pindai/masukkan kode ke aplikasi authenticator, lalu verifikasi.
            </p>
          </div>
        </div>

        {enrollment ? (
          <div className="mt-5 space-y-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="flex items-start gap-2 text-sm text-amber-800">
              <ShieldAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
              Tampil SEKALI. Jangan bagikan atau simpan di tempat publik.
              Belum ada library QR di proyek ini: masukkan secret manual
              (Base32) ke aplikasi authenticator.
            </p>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                Secret Base32
              </p>
              <code
                data-testid="totp-secret"
                className="mt-1 block break-all rounded bg-white px-3 py-2 font-mono text-sm"
              >
                {enrollment.secret}
              </code>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                URI otpauth
              </p>
              <code
                data-testid="otpauth-uri"
                className="mt-1 block break-all rounded bg-white px-3 py-2 font-mono text-xs"
              >
                {enrollment.otpauth_url}
              </code>
            </div>
          </div>
        ) : (
          <p className="mt-5 text-sm text-slate-500">Menyiapkan secret MFA…</p>
        )}

        <form className="mt-5 space-y-4" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Kode 6 digit
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono tracking-widest"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              maxLength={6}
            />
          </label>

          {error ? (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy || !enrollment}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <KeyRound aria-hidden size={18} />
            {busy ? "Memverifikasi…" : "Verifikasi dan aktifkan"}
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
