import { UserRound } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

/** Pasien TANPA akun/login (AGENTS.md §2) — bukan layar utama per peran. */
export function AksesPasienScreen() {
  return (
    <ScreenStub
      icon={UserRound}
      title="Akses Pasien (tanpa login)"
      description="Informasi tindak lanjut untuk pasien melalui tautan akses, tanpa membuat akun."
      iteration="Iterasi 3 (stub)"
    />
  );
}
