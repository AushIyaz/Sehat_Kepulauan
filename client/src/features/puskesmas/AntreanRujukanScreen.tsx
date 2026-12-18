import { ClipboardList } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function AntreanRujukanScreen() {
  return (
    <ScreenStub
      icon={ClipboardList}
      title="Antrean Rujukan"
      description="Daftar rujukan keluar dan status sinkronisasi antrean offline (≥ 72 jam)."
      iteration="Iterasi 1"
    />
  );
}
