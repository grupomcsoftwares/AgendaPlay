import type { FiscalEstimatedTaxes } from "@workspace/db";

const API_BASE = "https://api.fiscalapi.com.br/api/nfse";
const MAX_CERTIFICATE_BYTES = 100 * 1024;

export class FiscalApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(
    message: string,
    status: number,
    code: string | null = null,
  ) {
    super(message);
    this.name = "FiscalApiError";
    this.status = status;
    this.code = code;
  }
}

export type FiscalBusinessSettings = {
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
  estimatedTaxes: FiscalEstimatedTaxes | null;
  environment: FiscalEnvironment;
};

export type FiscalProviderNote = {
  id: string;
  status: string;
  numero_nfse?: string | null;
  chave_acesso?: string | null;
  erro_codigo?: string | null;
  erros?: Array<{ codigo?: string; descricao?: string; como_corrigir?: string }> | null;
  autorizada_em?: string | null;
};

type FiscalEnvironment = "producao" | "homologacao";

function apiKey(environment: FiscalEnvironment = "producao"): string {
  const variable = environment === "homologacao" ? "FISCALAPI_TEST_API_KEY" : "FISCALAPI_API_KEY";
  const key = process.env[variable]?.trim();
  if (!key) {
    throw new FiscalApiError(
      environment === "homologacao"
        ? "A chave de homologação da FiscalAPI ainda não está configurada."
        : "A chave de produção da FiscalAPI ainda não está configurada.",
      503,
      environment === "homologacao" ? "FISCALAPI_TEST_KEY_NOT_CONFIGURED" : "FISCALAPI_KEY_NOT_CONFIGURED",
    );
  }
  return key;
}

async function readProblem(response: Response): Promise<FiscalApiError> {
  const body = await response.json().catch(() => null) as {
    title?: string;
    detail?: string;
    code?: string;
    type?: string;
    erro_codigo?: string;
    errors?: Array<{ code?: string; detail?: string; message?: string }>;
  } | null;
  const code = body?.title ?? body?.erro_codigo ?? body?.code ?? null;
  const message = body?.detail
    ?? body?.errors?.map((item) => item.detail ?? item.message ?? item.code).filter(Boolean).join("; ")
    ?? "O provedor fiscal não conseguiu concluir a operação.";
  return new FiscalApiError(message.slice(0, 500), response.status, code);
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  environment: FiscalEnvironment = "producao",
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-API-Key", apiKey(environment));
  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new FiscalApiError("Não foi possível conectar ao provedor fiscal. Tente novamente.", 503, "FISCALAPI_UNAVAILABLE");
  }
  if (!response.ok) throw await readProblem(response);
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

export async function checkFiscalMunicipality(code: string): Promise<{
  cod_ibge: string;
  nome: string;
  uf: string;
  padrao_nacional: boolean | null;
}> {
  return requestJson(`/municipios/${encodeURIComponent(code)}`, {}, "homologacao");
}

export async function uploadFiscalCertificate(input: {
  fileName: string;
  fileBase64: string;
  password: string;
}): Promise<{ valido_ate: string; titular_cnpj: string; cnpj_raiz: string }> {
  const bytes = Buffer.from(input.fileBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_CERTIFICATE_BYTES) {
    throw new FiscalApiError("O certificado precisa ter até 100 KB.", 400, "INVALID_CERTIFICATE_SIZE");
  }
  const form = new FormData();
  const safeName = input.fileName.toLowerCase().endsWith(".p12") ? "certificado.p12" : "certificado.pfx";
  form.append("certificado", new Blob([bytes], { type: "application/x-pkcs12" }), safeName);
  form.append("senha", input.password);
  return requestJson("/certificados", { method: "PUT", body: form });
}

export async function createFiscalCompany(settings: FiscalBusinessSettings): Promise<{
  id: string;
  certificado?: { valido_ate?: string | null } | null;
  convenio_ok?: boolean | null;
  verificada?: boolean;
}> {
  const regime: Record<string, number> = {
    op_simp_nac: settings.simpleNationalOption,
    reg_esp_trib: settings.specialTaxRegime,
  };
  if (settings.simpleNationalOption === 3 && settings.simpleNationalTaxRule !== null) {
    regime.reg_ap_trib_sn = settings.simpleNationalTaxRule;
  }
  return requestJson("/empresas", {
    method: "POST",
    body: JSON.stringify({
      cnpj: settings.cnpj,
      razao_social: settings.legalName,
      cod_mun_ibge: settings.municipalityCodeIbge,
      ...(settings.municipalRegistration ? { im: settings.municipalRegistration } : {}),
      regime,
      serie: settings.dpsSeries,
      primeiro_ndps_producao: settings.firstProductionDpsNumber,
      auth_modo: "certificado",
    }),
  });
}

function saoPauloDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function buildFiscalInvoicePayload(
  settings: FiscalBusinessSettings,
  appointment: {
    reference: string;
    serviceName: string;
    servicePrice: string;
    completedAt: Date;
  },
  companyId: string,
) {
  const taxes = settings.estimatedTaxes ?? {};
  const values: Record<string, unknown> = {
    valor_servico: Number(appointment.servicePrice).toFixed(2),
    iss: {
      tributacao: settings.issTaxable,
      retido: settings.simpleNationalOption === 2 ? false : settings.issWithheld,
      ...(
        settings.issRate &&
        (settings.issWithheld ||
          settings.simpleNationalOption === 1 ||
          settings.simpleNationalOption === 3 && settings.simpleNationalTaxRule !== 1)
          ? { aliquota: settings.issRate }
          : {}
      ),
    },
  };
  if (!(Number(appointment.servicePrice) > 0)) {
    throw new FiscalApiError("O valor do serviço precisa ser maior que zero para emitir NFS-e.", 400, "INVALID_SERVICE_VALUE");
  }
  if (settings.simpleNationalOption === 3) {
    if (!taxes.simpleApproxPercent) {
      throw new FiscalApiError("Informe o percentual aproximado de tributos com seu contador.", 400, "FISCAL_TAX_PROFILE_INCOMPLETE");
    }
    values.percentual_tributos_aproximado = taxes.simpleApproxPercent;
  } else if (settings.simpleNationalOption === 1) {
    if (!taxes.federal || !taxes.state || !taxes.municipal) {
      throw new FiscalApiError("Informe os percentuais de tributos com seu contador.", 400, "FISCAL_TAX_PROFILE_INCOMPLETE");
    }
    values.tributos_aproximados = {
      federal: taxes.federal,
      estadual: taxes.state,
      municipal: taxes.municipal,
    };
  }
  return {
    empresa_id: companyId,
    ambiente: settings.environment,
    referencia: appointment.reference,
    ...(settings.simpleNationalOption === 2
      ? { preset: "simples_servico" }
      : {}),
    competencia: saoPauloDate(appointment.completedAt),
    tomador: { tipo: "nao_identificado" },
    servico: {
      codigo_tributacao_nacional: settings.nationalTaxCode.replaceAll(".", ""),
      descricao: `${settings.serviceDescription.trim()} - ${appointment.serviceName.trim()}`.slice(0, 2000),
    },
    valores: values,
  };
}

export async function issueFiscalInvoice(payload: ReturnType<typeof buildFiscalInvoicePayload>): Promise<FiscalProviderNote> {
  return requestJson("/notas", {
    method: "POST",
    headers: { "Idempotency-Key": payload.referencia },
    body: JSON.stringify(payload),
  }, payload.ambiente);
}

export async function getFiscalInvoice(providerNoteId: string, environment: FiscalEnvironment): Promise<FiscalProviderNote> {
  return requestJson(`/notas/${encodeURIComponent(providerNoteId)}`, {}, environment);
}

export async function getFiscalInvoicePdf(providerNoteId: string, environment: FiscalEnvironment): Promise<Response> {
  const response = await fetch(`${API_BASE}/notas/${encodeURIComponent(providerNoteId)}/pdf`, {
    headers: { "X-API-Key": apiKey(environment) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw await readProblem(response);
  return response;
}

export function normalizeFiscalError(error: unknown): { code: string | null; message: string } {
  if (error instanceof FiscalApiError) return { code: error.code, message: error.message };
  return { code: "FISCAL_ERROR", message: "Não foi possível emitir a NFS-e. Verifique os dados fiscais e tente novamente." };
}
