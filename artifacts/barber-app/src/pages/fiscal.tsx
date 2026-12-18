import { ReceiptText } from "lucide-react";
import { FiscalSettingsCard } from "@/components/FiscalSettingsCard";

export default function Fiscal() {
  return (
    <div className="flex-1 space-y-4 overflow-auto bg-background p-4 md:p-6">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight md:text-2xl">
          <ReceiptText className="h-5 w-5 text-emerald-400" />
          Nota fiscal
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Configure a emissão opcional de NFS-e e acompanhe as notas fiscais.
        </p>
      </header>
      <FiscalSettingsCard />
    </div>
  );
}
