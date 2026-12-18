import { MapPin } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function PembaruanPosisiScreen() {
  return (
    <ScreenStub
      icon={MapPin}
      title="Pembaruan Posisi"
      description="Kirim status & posisi transport berkala (store-and-forward saat offline)."
      iteration="Iterasi 1"
    />
  );
}
