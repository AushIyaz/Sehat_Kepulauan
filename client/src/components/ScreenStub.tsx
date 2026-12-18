import type { LucideIcon } from "lucide-react";
import { Construction } from "lucide-react";

interface ScreenStubProps {
  title: string;
  description: string;
  iteration: string;
  icon: LucideIcon;
}

/** Komponen stub umum: layar utama belum diimplementasikan penuh. */
export function ScreenStub({ title, description, iteration, icon: Icon }: ScreenStubProps) {
  return (
    <section className="mx-auto w-full max-w-3xl rounded-2xl border border-teal-100 bg-white p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
          <Icon aria-hidden size={22} />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-500">{description}</p>
        </div>
      </div>
      <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
        <Construction aria-hidden size={16} />
        Stub {iteration} — logika bisnis menyusul sesuai roadmap.
      </p>
    </section>
  );
}
