import { FolderUp } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function MigrasiF10Screen() {
  return (
    <ScreenStub
      icon={FolderUp}
      title="Migrasi F10"
      description="Pengiriman batch migrasi F10. Terblokir selama dpia_approved = false (BR-08)."
      iteration="Iterasi 3 (stub)"
    />
  );
}
