import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Download, FileKey2, Loader2, ReceiptText, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

type TaxEstimated = {
  simpleApproxPercent?: string;
  federal?: string;
  state?: string;
  municipal?: string;
};

type FiscalSettings = {
  id: number;
  cnpj: string;
  legalName: string;
  municipalityCodeIbge: string;
  municipalRegistration: string | null;
  simpleNationalOption: number;
  simpleNationalTaxRule: number | null;
  specialTaxRegime: number;
  dpsSeries: string;
  firstProductionDpsNumber: number;
  nationalTaxCode: string;
  serviceDescription: string;
  issTaxable: number;
  issWithheld: boolean;
  issRate: string | null;
  estimatedTaxes: TaxEstimated | null;
  providerCompanyId: string | null;
  providerMunicipalityName: string | null;
  providerMunicipalityUf: string | null;
  municipalityCovered: boolean | null;
  certificateValidUntil: string | null;
  homologationVerified: boolean;
  enabled: boolean;
  environment: "homologacao" | "producao";
};

type FiscalInvoice = {
  id: number;
  appointmentId: number | null;
  queueEntryId: number | null;
  serviceName: string;
  servicePrice: string;
  providerNoteId: string | null;
  status: string;
  environment: string;
  invoiceNumber: string | null;
  errorMessage: string | null;
  completedAt: string;
  createdAt: string;
};

type FiscalForm = {
  cnpj: string;
  legalName: string;
  municipalityCodeIbge: string;
  municipalRegistration: string;
  simpleNationalOption: string;
  simpleNationalTaxRule: string;
  specialTaxRegime: string;
  dpsSeries: string;
  firstProductionDpsNumber: string;
  nationalTaxCode: string;
  serviceDescription: string;
  issTaxable: string;
  issWithheld: boolean;
  issRate: string;
  simpleApproxPercent: string;
  federal: string;
  state: string;
  municipal: string;
};

const blankForm: FiscalForm = {
  cnpj: "",
  legalName: "",
  municipalityCodeIbge: "",
  municipalRegistration: "",
  simpleNationalOption: "2",
  simpleNationalTaxRule: "1",
  specialTaxRegime: "0",
  dpsSeries: "00001",
  firstProductionDpsNumber: "1",
  nationalTaxCode: "",
  serviceDescription: "Serviço de barbearia",
  issTaxable: "1",
  issWithheld: false,
  issRate: "",
  simpleApproxPercent: "",
  federal: "",
  state: "",
  municipal: "",
};

async function readError(response: Response): Promise<string> {
  const data = await response.json().catch(() => ({})) as { error?: string };
  return data.error ?? "Não foi possível concluir a operação fiscal.";
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await readError(response));
  return response.json() as Promise<T>;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("pt-BR");
}

function invoiceStatus(status: string): string {
  const labels: Record<string, string> = {
    queued: "Aguardando envio",
    pending: "Em processamento",
    authorized: "Autorizada",
    rejected: "Rejeitada",
    cancelled: "Cancelada",
    replaced: "Substituída",
    cancelling: "Cancelamento em análise",
  };
  return labels[status] ?? status;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export function FiscalSettingsCard() {
  const [form, setForm] = useState<FiscalForm>(blankForm);
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [certificatePassword, setCertificatePassword] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const settingsQuery = useQuery<FiscalSettings | null>({
    queryKey: ["fiscal-settings"],
    queryFn: async () => {
      const response = await fetch("/api/fiscal/settings", { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      return response.json() as Promise<FiscalSettings | null>;
    },
  });
  const fiscal = settingsQuery.data;
  const invoicesQuery = useQuery<FiscalInvoice[]>({
    queryKey: ["fiscal-invoices"],
    queryFn: async () => {
      const response = await fetch("/api/fiscal/invoices", { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      return response.json() as Promise<FiscalInvoice[]>;
    },
    enabled: Boolean(fiscal?.enabled),
    refetchInterval: (query) => {
      const items = query.state.data as FiscalInvoice[] | undefined;
      return items?.some((item) => ["queued", "pending"].includes(item.status)) ? 15000 : false;
    },
  });

  useEffect(() => {
    if (!fiscal) return;
    setForm({
      cnpj: fiscal.cnpj,
      legalName: fiscal.legalName,
      municipalityCodeIbge: fiscal.municipalityCodeIbge,
      municipalRegistration: fiscal.municipalRegistration ?? "",
      simpleNationalOption: String(fiscal.simpleNationalOption),
      simpleNationalTaxRule: String(fiscal.simpleNationalTaxRule ?? 1),
      specialTaxRegime: String(fiscal.specialTaxRegime),
      dpsSeries: fiscal.dpsSeries,
      firstProductionDpsNumber: String(fiscal.firstProductionDpsNumber),
      nationalTaxCode: fiscal.nationalTaxCode,
      serviceDescription: fiscal.serviceDescription,
      issTaxable: String(fiscal.issTaxable),
      issWithheld: fiscal.issWithheld,
      issRate: fiscal.issRate ?? "",
      simpleApproxPercent: fiscal.estimatedTaxes?.simpleApproxPercent ?? "",
      federal: fiscal.estimatedTaxes?.federal ?? "",
      state: fiscal.estimatedTaxes?.state ?? "",
      municipal: fiscal.estimatedTaxes?.municipal ?? "",
    });
  }, [fiscal?.id]);

  const configIsLocked = Boolean(fiscal?.providerCompanyId);
  const update = (patch: Partial<FiscalForm>) => setForm((current) => ({ ...current, ...patch }));
  const refreshData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["fiscal-settings"] }),
      queryClient.invalidateQueries({ queryKey: ["fiscal-invoices"] }),
    ]);
  };
  const runAction = async <T,>(label: string, action: () => Promise<T>, success: string): Promise<T | null> => {
    setBusyAction(label);
    try {
      const result = await action();
      await refreshData();
      toast({ title: success });
      return result;
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Operação fiscal não concluída.", variant: "destructive" });
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const saveSettings = async () => {
    setBusyAction("save");
    try {
      const response = await fetch("/api/fiscal/settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cnpj: form.cnpj,
          legalName: form.legalName,
          municipalityCodeIbge: form.municipalityCodeIbge,
          municipalRegistration: form.municipalRegistration || null,
          simpleNationalOption: Number(form.simpleNationalOption),
          simpleNationalTaxRule: form.simpleNationalOption === "3" ? Number(form.simpleNationalTaxRule) : null,
          specialTaxRegime: Number(form.specialTaxRegime),
          dpsSeries: form.dpsSeries,
          firstProductionDpsNumber: Number(form.firstProductionDpsNumber),
          nationalTaxCode: form.nationalTaxCode,
          serviceDescription: form.serviceDescription,
          issTaxable: Number(form.issTaxable),
          issWithheld: form.issWithheld,
          issRate: form.issRate || null,
          estimatedTaxes: {
            simpleApproxPercent: form.simpleApproxPercent || undefined,
            federal: form.federal || undefined,
            state: form.state || undefined,
            municipal: form.municipal || undefined,
          },
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const saved = await response.json() as FiscalSettings;
      queryClient.setQueryData(["fiscal-settings"], saved);
      toast({ title: "Dados fiscais salvos" });
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Não foi possível salvar os dados fiscais.", variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const checkCity = () => runAction("city", async () => {
    const result = await postJson<{ nome: string; uf: string; padrao_nacional: boolean | null }>("/api/fiscal/check-city", {
      municipalityCodeIbge: form.municipalityCodeIbge,
    });
    return result;
  }, "Consulta de cobertura concluída");

  const uploadCertificate = async () => {
    if (!certificateFile) {
      toast({ title: "Selecione o arquivo do certificado.", variant: "destructive" });
      return;
    }
    if (certificateFile.size > 100 * 1024) {
      toast({ title: "O certificado precisa ter até 100 KB.", variant: "destructive" });
      return;
    }
    setBusyAction("certificate");
    try {
      const fileBase64 = toBase64(await certificateFile.arrayBuffer());
      const response = await fetch("/api/fiscal/certificate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: certificateFile.name, fileBase64, password: certificatePassword }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setCertificatePassword("");
      setCertificateFile(null);
      await refreshData();
      toast({ title: "Certificado validado e enviado ao provedor" });
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Não foi possível enviar o certificado.", variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const registerCompany = () => runAction("register", () =>
    postJson<FiscalSettings>("/api/fiscal/register-company", {}),
  "Barbearia cadastrada no provedor");

  const activate = (environment: "homologacao" | "producao", enabled: boolean) => {
    if (environment === "producao" && enabled) {
      const accepted = window.confirm(
        "Ativar emissão oficial? Cada NFS-e autorizada pode gerar cobrança do provedor (a partir de R$ 0,15 na tabela consultada). A emissão não poderá ser desfeita como um simples comprovante.",
      );
      if (!accepted) return;
    }
    return runAction("activate", () => postJson<FiscalSettings>("/api/fiscal/activate", {
      environment,
      enabled,
      ...(environment === "producao" && enabled ? { confirmProduction: true } : {}),
    }), enabled
      ? environment === "producao" ? "Emissão oficial ativada" : "Homologação ativada"
      : "Emissão fiscal desativada");
  };

  const retryInvoice = (invoiceId: number) => runAction(`retry-${invoiceId}`, () =>
    postJson<FiscalInvoice>(`/api/fiscal/invoices/${invoiceId}/retry`, {}),
  "Nova tentativa de emissão enviada");

  const downloadPdf = async (invoiceId: number) => {
    setBusyAction(`pdf-${invoiceId}`);
    try {
      const response = await fetch(`/api/fiscal/invoices/${invoiceId}/pdf`, { credentials: "include" });
      if (!response.ok) throw new Error(await readError(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `danfse-${invoiceId}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Não foi possível baixar a NFS-e.", variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const lockedFields = configIsLocked ? "Dados do emissor, regime, cidade e série ficam bloqueados após o cadastro no provedor." : null;
  const hasInvoiceTaxProfile = form.simpleNationalOption === "2"
    || form.simpleNationalOption === "3" && Boolean(form.simpleApproxPercent)
    || form.simpleNationalOption === "1" && Boolean(form.federal && form.state && form.municipal);

  return (
    <Card className="max-w-7xl border-emerald-500/25 bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ReceiptText className="h-4 w-4 text-emerald-400" />
          Nota fiscal de serviço (NFS-e)
        </CardTitle>
        <CardDescription>
          Opcional e desativada por padrão. Não é preciso cadastrar dados fiscais para usar o AgendaPlay; só haverá emissão se o barbeiro configurar a FiscalAPI e ativar a homologação ou a produção.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {settingsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando configuração fiscal…</div>
        ) : settingsQuery.isError ? (
          <div className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{settingsQuery.error.message}</div>
        ) : (
          <>
            <div className="rounded-md border border-amber-500/25 bg-amber-500/5 p-3 text-xs leading-relaxed text-muted-foreground">
              A FiscalAPI cobra por NFS-e autorizada em produção, conforme o plano contratado. Informe os códigos e valores fiscais confirmados pelo contador. O certificado A1 e a senha são enviados diretamente ao provedor, não ficam salvos no AgendaPlay. A cobertura depende do município e do regime tributário. Se já emitiu notas em outro sistema, confirme com o contador a série e o próximo número de DPS antes de cadastrar. Como o cadastro de clientes não possui CPF/CNPJ, o tomador será enviado como não identificado; confirme se isso é permitido no seu município.
            </div>
            <p className="text-xs text-muted-foreground">
              Para conectar a conta do provedor, configure as chaves de produção e homologação da FiscalAPI nos Segredos do Replit. Não cole essas chaves nem a senha do certificado nesta tela de conversa.
            </p>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="CNPJ do emissor"><Input value={form.cnpj} onChange={(event) => update({ cnpj: event.target.value })} disabled={configIsLocked} inputMode="numeric" placeholder="00.000.000/0000-00" /></Field>
              <Field label="Razão social"><Input value={form.legalName} onChange={(event) => update({ legalName: event.target.value })} disabled={configIsLocked} /></Field>
              <Field label="Código IBGE do município"><Input value={form.municipalityCodeIbge} onChange={(event) => update({ municipalityCodeIbge: event.target.value.replace(/\D/g, "").slice(0, 7) })} disabled={configIsLocked} inputMode="numeric" placeholder="7 dígitos" /></Field>
              <Field label="Inscrição municipal (se exigida)"><Input value={form.municipalRegistration} onChange={(event) => update({ municipalRegistration: event.target.value })} disabled={configIsLocked} /></Field>
              <Field label="Regime tributário">
                <Select value={form.simpleNationalOption} onValueChange={(value) => update({ simpleNationalOption: value, ...(value === "2" ? { issWithheld: false, issTaxable: "1" } : {}) })} disabled={configIsLocked}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2">MEI</SelectItem>
                    <SelectItem value="3">ME/EPP do Simples</SelectItem>
                    <SelectItem value="1">Não optante</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {form.simpleNationalOption === "3" && (
                <Field label="Apuração do ISS no Simples">
                  <Select value={form.simpleNationalTaxRule} onValueChange={(value) => update({ simpleNationalTaxRule: value })} disabled={configIsLocked}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">ISS pelo Simples</SelectItem>
                      <SelectItem value="2">ISS por fora</SelectItem>
                      <SelectItem value="3">Tributos por fora</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field label="Regime especial de tributação">
                <Select value={form.specialTaxRegime} onValueChange={(value) => update({ specialTaxRegime: value })} disabled={configIsLocked}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Nenhum</SelectItem>
                    <SelectItem value="1">Ato cooperado</SelectItem>
                    <SelectItem value="2">Estimativa</SelectItem>
                    <SelectItem value="3">Microempresa municipal</SelectItem>
                    <SelectItem value="4">Notário ou registrador</SelectItem>
                    <SelectItem value="5">Profissional autônomo</SelectItem>
                    <SelectItem value="6">Sociedade de profissionais</SelectItem>
                    <SelectItem value="9">Outro (confirmar com contador)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Série da DPS (5 dígitos)"><Input value={form.dpsSeries} onChange={(event) => update({ dpsSeries: event.target.value.replace(/\D/g, "").slice(0, 5) })} disabled={configIsLocked} inputMode="numeric" /></Field>
              <Field label="Próximo número de DPS em produção"><Input value={form.firstProductionDpsNumber} onChange={(event) => update({ firstProductionDpsNumber: event.target.value.replace(/\D/g, "").slice(0, 9) })} disabled={configIsLocked} inputMode="numeric" /></Field>
              <Field label="Código nacional do serviço"><Input value={form.nationalTaxCode} onChange={(event) => update({ nationalTaxCode: event.target.value.replace(/[^\d.]/g, "").slice(0, 8) })} placeholder="Confirme com seu contador" inputMode="numeric" /></Field>
              <Field label="Descrição fiscal do serviço"><Input value={form.serviceDescription} onChange={(event) => update({ serviceDescription: event.target.value })} /></Field>
              {form.simpleNationalOption !== "2" && (
                <Field label="Tratamento do ISS">
                  <Select value={form.issTaxable} onValueChange={(value) => update({ issTaxable: value })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="1">Tributável</SelectItem><SelectItem value="4">Não incidência</SelectItem></SelectContent>
                  </Select>
                </Field>
              )}
              {form.simpleNationalOption !== "2" && (
                <Field label="Alíquota de ISS (%)"><Input value={form.issRate} onChange={(event) => update({ issRate: event.target.value })} placeholder="Informe se aplicável" inputMode="decimal" /></Field>
              )}
            </div>

            {form.simpleNationalOption === "3" && (
              <Field label="Percentual aproximado de tributos (%)">
                <Input className="max-w-xs" value={form.simpleApproxPercent} onChange={(event) => update({ simpleApproxPercent: event.target.value })} inputMode="decimal" />
              </Field>
            )}
            {form.simpleNationalOption === "1" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Tributos federais (%)"><Input value={form.federal} onChange={(event) => update({ federal: event.target.value })} inputMode="decimal" /></Field>
                <Field label="Tributos estaduais (%)"><Input value={form.state} onChange={(event) => update({ state: event.target.value })} inputMode="decimal" /></Field>
                <Field label="Tributos municipais (%)"><Input value={form.municipal} onChange={(event) => update({ municipal: event.target.value })} inputMode="decimal" /></Field>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 border-t border-border pt-4">
              {form.simpleNationalOption !== "2" && (
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={form.issWithheld} onCheckedChange={(checked) => update({ issWithheld: checked })} />
                  ISS retido pelo tomador
                </label>
              )}
              {form.issWithheld && (
                <span className="text-xs text-muted-foreground">Confirme com o contador se o serviço deve ser emitido com retenção.</span>
              )}
              <Button size="sm" onClick={saveSettings} disabled={busyAction !== null || !hasInvoiceTaxProfile}>
                {busyAction === "save" ? "Salvando…" : "Salvar dados fiscais"}
              </Button>
              {configIsLocked && <span className="text-xs text-muted-foreground">{lockedFields}</span>}
            </div>

            <div className="grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4 text-emerald-400" />Cobertura do município</div>
                <p className="text-xs text-muted-foreground">
                  {fiscal?.providerMunicipalityName
                    ? `${fiscal.providerMunicipalityName}/${fiscal.providerMunicipalityUf}: ${fiscal.municipalityCovered ? "padrão nacional disponível" : fiscal.municipalityCovered === false ? "fora do padrão nacional; confirme a exceção do seu regime" : "cobertura não confirmada"}`
                    : "Salve os dados e consulte a cobertura antes de cadastrar o emissor."}
                </p>
                <Button size="sm" variant="outline" onClick={() => void checkCity()} disabled={!fiscal || busyAction !== null}>
                  {busyAction === "city" ? "Consultando…" : "Consultar cobertura"}
                </Button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium"><FileKey2 className="h-4 w-4 text-emerald-400" />Certificado digital A1</div>
                <p className="text-xs text-muted-foreground">
                  {fiscal?.certificateValidUntil
                    ? `Certificado aceito; validade até ${formatDate(fiscal.certificateValidUntil)}. O arquivo não fica armazenado no app.`
                    : "Envie o e-CNPJ A1 (.pfx/.p12) correspondente ao CNPJ cadastrado. Máximo de 100 KB."}
                </p>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Input type="file" accept=".pfx,.p12,application/x-pkcs12" onChange={(event) => setCertificateFile(event.target.files?.[0] ?? null)} aria-label="Arquivo do certificado A1" />
                  <Input type="password" autoComplete="new-password" value={certificatePassword} onChange={(event) => setCertificatePassword(event.target.value)} placeholder="Senha (se houver)" aria-label="Senha do certificado (se houver)" />
                  <Button size="sm" variant="outline" onClick={() => void uploadCertificate()} disabled={!fiscal || busyAction !== null}>
                    {busyAction === "certificate" ? "Enviando…" : "Enviar A1"}
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button size="sm" variant="outline" onClick={() => void registerCompany()} disabled={!fiscal?.certificateValidUntil || Boolean(fiscal.providerCompanyId) || busyAction !== null}>
                {busyAction === "register" ? "Cadastrando…" : fiscal?.providerCompanyId ? "Emissor cadastrado" : "Cadastrar emissor"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void activate("homologacao", true)} disabled={!fiscal?.providerCompanyId || !hasInvoiceTaxProfile || busyAction !== null}>
                Ativar homologação
              </Button>
              <Button size="sm" onClick={() => void activate("producao", true)} disabled={!fiscal?.providerCompanyId || !fiscal.homologationVerified || !hasInvoiceTaxProfile || busyAction !== null}>
                Ativar produção
              </Button>
              {fiscal?.providerCompanyId && !fiscal.homologationVerified && (
                <span className="text-xs text-muted-foreground">Autorize uma nota de teste em homologação antes da produção.</span>
              )}
              {fiscal?.enabled && (
                <Button size="sm" variant="destructive" onClick={() => void activate(fiscal.environment, false)} disabled={busyAction !== null}>
                  Desativar emissão
                </Button>
              )}
              {fiscal?.enabled && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {fiscal.environment === "producao" ? "Produção ativa" : "Homologação ativa"}
                </span>
              )}
            </div>

            <div className="border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-sm font-medium">Notas emitidas</div>
                <Button variant="ghost" size="sm" className="h-7" onClick={() => void invoicesQuery.refetch()} disabled={invoicesQuery.isFetching}>
                  <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${invoicesQuery.isFetching ? "animate-spin" : ""}`} />Atualizar
                </Button>
              </div>
              {!fiscal?.enabled ? (
                <p className="text-xs text-muted-foreground">Ative a homologação para gerar notas de teste, ou a produção para emitir notas fiscais oficiais.</p>
              ) : invoicesQuery.isError ? (
                <p className="text-xs text-destructive">{invoicesQuery.error.message}</p>
              ) : invoicesQuery.data?.length ? (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {invoicesQuery.data.map((invoice) => (
                    <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                      <div>
                        <span className="font-medium">
                          {invoice.appointmentId !== null
                            ? `Agendamento #${invoice.appointmentId}`
                            : `Atendimento avulso #${invoice.queueEntryId}`}
                        </span>
                        <span className="ml-2 text-muted-foreground">{invoice.serviceName} · R$ {Number(invoice.servicePrice).toFixed(2)}</span>
                        <span className="ml-2 text-muted-foreground">{invoiceStatus(invoice.status)}</span>
                        {invoice.invoiceNumber && <span className="ml-2 text-muted-foreground">Nº {invoice.invoiceNumber}</span>}
                        {invoice.environment === "homologacao" && <span className="ml-2 text-amber-400">Teste sem validade fiscal</span>}
                        {invoice.errorMessage && <p className="mt-1 text-destructive">{invoice.errorMessage}</p>}
                      </div>
                      <div className="flex gap-1">
                      {(invoice.status === "rejected" || invoice.status === "queued" && !invoice.providerNoteId) && (
                          <Button size="sm" variant="outline" className="h-7" onClick={() => void retryInvoice(invoice.id)} disabled={busyAction !== null}>
                            {busyAction === `retry-${invoice.id}` ? "Enviando…" : "Tentar novamente"}
                          </Button>
                        )}
                        {invoice.status === "authorized" && invoice.environment === "producao" && (
                          <Button size="sm" variant="outline" className="h-7" onClick={() => void downloadPdf(invoice.id)} disabled={busyAction !== null}>
                            <Download className="mr-1 h-3 w-3" />DANFSe
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Nenhuma NFS-e foi solicitada ainda.</p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
