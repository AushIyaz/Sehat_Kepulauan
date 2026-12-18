import { ShieldCheck } from "lucide-react";
import { ScreenStub } from "../../components/ScreenStub";

export function AuditOperasionalScreen() {
  return (
    <ScreenStub
      icon={ShieldCheck}
      title="Audit Operasional"
      description="Telaah audit_logs (append-only) dan konflik sinkronisasi."
      iteration="Iterasi 1"
    />
  );
}
