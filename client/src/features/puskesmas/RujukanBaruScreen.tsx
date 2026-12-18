import { Send } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function RujukanBaruScreen() {
  return (
    <ScreenStub
      icon={Send}
      title="Rujukan Baru"
      description="Buat rujukan dari PUSKESMAS (Iterasi 1). Mode gawat darurat F4: Kirim Dulu, Data Menyusul."
      iteration="Iterasi 1"
    />
  );
}
