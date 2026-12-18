import { useState, type FormEvent } from "react";
import { KeyRound, LogIn, ShieldCheck } from "lucide-react";
import { useAuth } from "../../lib/authStore";
import { pesanGalat } from "../../lib/pesan";

const AKTOR = [
  { kode: "PUSKESMAS", label: "Puskesmas" },
  { kode: "RS", label: "Rumah Sakit" },
  { kode: "TRANSPORT", label: "Transport" },
  { kode: "DINKES", label: "Dinas Kesehatan" },
] as const;

/** Login 4 aktor internal. Peran ditentukan server dari akun, bukan pilihan UI. */
export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(username.trim(), password);
      setPassword("");
    } catch (err) {
      setError(pesanGalat(err, "login"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-teal-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
            <ShieldCheck aria-hidden size={24} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-teal-800">SehatKepulauan</h1>
            <p className="text-sm text-slate-500">
              Masuk untuk tenaga kesehatan internal
            </p>
          </div>
        </div>

        <form className="mt-6 space-y-4" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Username
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={3}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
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
            {busy ? <KeyRound aria-hidden size={18} /> : <LogIn aria-hidden size={18} />}
            {busy ? "Memeriksa…" : "Masuk"}
          </button>
        </form>

        <p className="mt-5 text-xs text-slate-500">
          Akun tersedia untuk aktor:{" "}
          {AKTOR.map((a) => a.label).join(", ")}. MFA wajib untuk RS dan akun
          yang mengaktifkannya.
        </p>
      </section>
    </main>
  );
}
