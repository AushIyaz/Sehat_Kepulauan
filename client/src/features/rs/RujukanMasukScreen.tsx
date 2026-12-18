import { Inbox } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function RujukanMasukScreen() {
  return (
    <ScreenStub
      icon={Inbox}
      title="Rujukan Masuk"
      description="Terima/tolak rujukan di RS. Penolakan non-darurat wajib alasan + alternatif (BR-04); F4 mematikan tombol tolak (BR-03)."
      iteration="Iterasi 1"
    />
  );
}
