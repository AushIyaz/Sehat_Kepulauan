import type { ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";
import type { ReferralStatus, Urgency } from "@sehatkepulauan/shared";
import { STATUS_LABEL, URGENCY_LABEL, statusTone } from "../lib/referralLabels";

export function Card({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-teal-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          {description ? <p className="text-sm text-slate-500">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
      {message}
    </p>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700">
      {label}
      {children}
      {hint && !error ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
      {error ? (
        <span role="alert" className="mt-1 block text-xs font-normal text-rose-600">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/60 px-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center gap-2">
          <h3 className="mr-auto text-lg font-semibold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X aria-hidden size={18} />
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: ReferralStatus }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone(status)}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function UrgencyBadge({
  urgency,
  emergency,
  completenessPct,
}: {
  urgency: Urgency;
  emergency?: boolean;
  completenessPct?: number;
}) {
  if (emergency || urgency === "GAWAT_DARURAT") {
    const suffix = emergency
      ? completenessPct === 100
        ? " — DATA LENGKAP"
        : " — DATA MENYUSUL"
      : "";
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
        <AlertTriangle aria-hidden size={12} />
        GAWAT DARURAT{suffix}
      </span>
    );
  }
  const tone =
    urgency === "MENDESAK"
      ? "bg-amber-100 text-amber-800"
      : "bg-slate-100 text-slate-600";
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>
      {URGENCY_LABEL[urgency]}
    </span>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <p className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
      {message}
    </p>
  );
}

export function LoadingLine({ text = "Memuat…" }: { text?: string }) {
  return <p className="text-sm text-slate-500">{text}</p>;
}
