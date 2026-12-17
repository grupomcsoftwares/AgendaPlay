import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  appointmentsTable,
  fiscalInvoicesTable,
  fiscalSettingsTable,
  queueTable,
  type FiscalEstimatedTaxes,
} from "@workspace/db";
import { requireActiveAuth } from "../middleware/accountActive.js";
import {
  buildFiscalInvoicePayload,
  checkFiscalMunicipality,
  createFiscalCompany,
  FiscalApiError,
  getFiscalInvoice,
  getFiscalInvoicePdf,
  issueFiscalInvoice,
  normalizeFiscalError,
  uploadFiscalCertificate,
} from "../lib/fiscalApi.js";

const router: IRouter = Router();
const CNPJ_DIGITS = /^\d{14}$/;

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function isValidCnpj(value: string): boolean {
  const cnpj = digits(value);
  if (!CNPJ_DIGITS.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calculateDigit = (base: string, weights: number[]) => {
    const sum = [...base].reduce((total, digit, index) => total + Number(digit) * weights[index]!, 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = calculateDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = calculateDigit(cnpj.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cnpj.endsWith(`${first}${second}`);
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maxLength ? normalized : null;
}

function decimal(value: unknown, max: number): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return null;
  return parsed.toFixed(2);
}

function isValidSettingsBody(body: unknown): body is {
  cnpj: string;
  legalName: string;
  municipalityCodeIbge: string;
  municipalRegistration?: string | null;
  simpleNationalOption: number;
  simpleNationalTaxRule?: number | null;
  specialTaxRegime: number;
  dpsSeries: string;
  firstProductionDpsNumber: number;
  nationalTaxCode: string;
  serviceDescription: string;
  issTaxable: number;
  issWithheld: boolean;
  issRate?: string | null;
  estimatedTaxes?: FiscalEstimatedTaxes | null;
} {
  if (!body || typeof body !== "object") return false;
  const value = body as Record<string, unknown>;
  const cnpj = typeof value.cnpj === "string" ? digits(value.cnpj) : "";
  const tax = value.estimatedTaxes as Record<string, unknown> | null | undefined;
  const simpleNationalOption = Number(value.simpleNationalOption);
  return isValidCnpj(cnpj)
    && Boolean(text(value.legalName, 150))
    && /^\d{7}$/.test(String(value.municipalityCodeIbge ?? ""))
    && (value.municipalRegistration == null || typeof value.municipalRegistration === "string" && value.municipalRegistration.length <= 15)
    && [1, 2, 3].includes(simpleNationalOption)
    && (simpleNationalOption !== 3 || [1, 2, 3].includes(Number(value.simpleNationalTaxRule)))
    && (simpleNationalOption !== 2 || value.issWithheld === false && Number(value.issTaxable) === 1)
    && [0, 1, 2, 3, 4, 5, 6, 9].includes(Number(value.specialTaxRegime))
    && /^\d{5}$/.test(String(value.dpsSeries ?? ""))
    && Number(value.dpsSeries) >= 1 && Number(value.dpsSeries) <= 49999
    && Number.isInteger(Number(value.firstProductionDpsNumber))
    && Number(value.firstProductionDpsNumber) >= 1
    && /^\d{6}$/.test(digits(String(value.nationalTaxCode ?? "")))
    && Boolean(text(value.serviceDescription, 1500))
    && [1, 4].includes(Number(value.issTaxable))
    && typeof value.issWithheld === "boolean"
    && (value.issRate == null || decimal(value.issRate, 100) !== null)
    && (!value.issWithheld || value.issRate != null)
    && (simpleNationalOption !== 1 || value.issRate != null)
    && (simpleNationalOption !== 3 || Number(value.simpleNationalTaxRule) === 1 || value.issRate != null)
    && (tax == null || typeof tax === "object"
      && ["simpleApproxPercent", "federal", "state", "municipal"].every((key) =>
        tax[key] == null || decimal(tax[key], 100) !== null
      ));
}

function safeFiscalSettings(settings: typeof fiscalSettingsTable.$inferSelect | undefined) {
  if (!settings) return null;
  return {
    ...settings,
    certificatePresent: Boolean(settings.certificateValidUntil),
  };
}

function mapProviderStatus(status: string): string {
  switch (status) {
    case "autorizada": return "authorized";
    case "rejeitada": return "rejected";
    case "cancelada": return "cancelled";
    case "substituida": return "replaced";
    case "cancelando": return "cancelling";
    case "processando":
    case "pendente": return "pending";
    default: return "pending";
  }
}

async function recordFiscalPreflightFailure(
  userId: string,
  service: {
    appointmentId: number | null;
    queueEntryId: number | null;
    serviceName: string;
    servicePrice: string;
    completedAt: Date;
    reference: string;
  },
  code: string,
  message: string,
  environment: string,
): Promise<void> {
  const [existing] = await db.select({ id: fiscalInvoicesTable.id })
    .from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.userId, userId), eq(fiscalInvoicesTable.reference, service.reference)))
    .limit(1);
  if (existing) return;
  await db.insert(fiscalInvoicesTable).values({
    userId,
    appointmentId: service.appointmentId,
    queueEntryId: service.queueEntryId,
    serviceName: service.serviceName,
    servicePrice: service.servicePrice,
    completedAt: service.completedAt,
    reference: service.reference,
    environment,
    status: "rejected",
    errorCode: code,
    errorMessage: message,
  }).onConflictDoNothing();
}

async function submitInvoice(userId: string, appointmentId: number): Promise<void> {
  const [config] = await db.select().from(fiscalSettingsTable)
    .where(and(eq(fiscalSettingsTable.userId, userId), eq(fiscalSettingsTable.enabled, true)))
    .limit(1);
  const [appointment] = await db.select().from(appointmentsTable)
    .where(and(
      eq(appointmentsTable.id, appointmentId),
      eq(appointmentsTable.userId, userId),
      eq(appointmentsTable.status, "completed"),
    ))
    .limit(1);
  if (!appointment) return;

  const service = {
    appointmentId,
    queueEntryId: null,
    serviceName: appointment.serviceName,
    servicePrice: appointment.servicePrice,
    completedAt: new Date(),
    reference: `agendaplay-a-${appointment.id}`,
  };
  if (!config) return;
  if (!config.providerCompanyId) {
    await recordFiscalPreflightFailure(userId, service, "FISCAL_COMPANY_NOT_REGISTERED", "Cadastre a barbearia na FiscalAPI antes de emitir.", config.environment);
    return;
  }
  if (!config.certificateValidUntil || config.certificateValidUntil <= new Date()) {
    await recordFiscalPreflightFailure(userId, service, "FISCAL_CERTIFICATE_EXPIRED", "Envie ou renove o certificado A1 para emitir esta NFS-e.", config.environment);
    return;
  }
  await submitFiscalService(userId, config, service);
}

async function submitQueueInvoice(
  userId: string,
  queueEntryId: number,
  snapshot?: typeof queueTable.$inferSelect,
): Promise<void> {
  const [config] = await db.select().from(fiscalSettingsTable)
    .where(and(eq(fiscalSettingsTable.userId, userId), eq(fiscalSettingsTable.enabled, true)))
    .limit(1);

  const [entry] = snapshot
    ? [snapshot]
    : await db.select().from(queueTable)
      .where(and(
        eq(queueTable.id, queueEntryId),
        eq(queueTable.userId, userId),
        eq(queueTable.status, "completed"),
      ))
      .limit(1);
  if (!entry || entry.userId !== userId || entry.appointmentId !== null) return;

  const service = {
    appointmentId: null,
    queueEntryId,
    serviceName: entry.serviceName,
    servicePrice: entry.servicePrice,
    completedAt: new Date(),
    reference: `agendaplay-q-${queueEntryId}`,
  };
  if (!config) return;
  if (!config.providerCompanyId) {
    await recordFiscalPreflightFailure(userId, service, "FISCAL_COMPANY_NOT_REGISTERED", "Cadastre a barbearia na FiscalAPI antes de emitir.", config.environment);
    return;
  }
  if (!config.certificateValidUntil || config.certificateValidUntil <= new Date()) {
    await recordFiscalPreflightFailure(userId, service, "FISCAL_CERTIFICATE_EXPIRED", "Envie ou renove o certificado A1 para emitir esta NFS-e.", config.environment);
    return;
  }
  await submitFiscalService(userId, config, service);
}

async function submitFiscalService(
  userId: string,
  config: typeof fiscalSettingsTable.$inferSelect,
  service: {
    appointmentId: number | null;
    queueEntryId: number | null;
    serviceName: string;
    servicePrice: string;
    completedAt: Date;
    reference: string;
  },
): Promise<void> {
  if (!config.providerCompanyId || !config.certificateValidUntil || config.certificateValidUntil <= new Date()) return;
  if (config.environment !== "producao" && config.environment !== "homologacao") return;
  const providerConfig = {
    ...config,
    environment: config.environment as "producao" | "homologacao",
  };
  const reference = service.reference;
  const [existing] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.userId, userId), eq(fiscalInvoicesTable.reference, reference)))
    .limit(1);
  if (existing && existing.status !== "rejected" && !(existing.status === "queued" && !existing.providerNoteId)) return;

  let invoice = existing;
  if (!invoice) {
    [invoice] = await db.insert(fiscalInvoicesTable).values({
      userId,
      appointmentId: service.appointmentId,
      queueEntryId: service.queueEntryId,
      serviceName: service.serviceName,
      servicePrice: service.servicePrice,
      completedAt: service.completedAt,
      reference,
      environment: config.environment,
      status: "queued",
    }).onConflictDoNothing().returning();
  }
  if (!invoice) return;
  if (invoice.environment !== config.environment) {
    await db.update(fiscalInvoicesTable).set({
      status: "rejected",
      errorCode: "FISCAL_ENVIRONMENT_CHANGED",
      errorMessage: "Esta NFS-e pertence a outro ambiente. Não reenvie em um ambiente diferente.",
      updatedAt: new Date(),
    }).where(eq(fiscalInvoicesTable.id, invoice.id));
    return;
  }

  try {
    const payload = buildFiscalInvoicePayload(providerConfig, {
      reference: invoice.reference,
      serviceName: invoice.serviceName,
      servicePrice: invoice.servicePrice,
      completedAt: invoice.completedAt,
    }, config.providerCompanyId);
    const result = await issueFiscalInvoice(payload);
    await db.update(fiscalInvoicesTable).set({
      providerNoteId: result.id,
      status: mapProviderStatus(result.status),
      invoiceNumber: result.numero_nfse ?? null,
      accessKey: result.chave_acesso ?? null,
      errorCode: result.erro_codigo ?? null,
      errorMessage: result.erros?.map((item) => item.descricao).filter(Boolean).join("; ") ?? null,
      authorizedAt: result.autorizada_em ? new Date(result.autorizada_em) : null,
      updatedAt: new Date(),
    }).where(eq(fiscalInvoicesTable.id, invoice.id));
    if (config.environment === "homologacao" && result.status === "autorizada") {
      await db.update(fiscalSettingsTable).set({ homologationVerified: true, updatedAt: new Date() })
        .where(eq(fiscalSettingsTable.userId, userId));
    }
  } catch (error) {
    const normalized = normalizeFiscalError(error);
    await db.update(fiscalInvoicesTable).set({
      status: "rejected",
      errorCode: normalized.code,
      errorMessage: normalized.message,
      updatedAt: new Date(),
    }).where(eq(fiscalInvoicesTable.id, invoice.id));
  }
}

async function retryFiscalInvoice(userId: string, invoiceId: number): Promise<void> {
  const [invoice] = await db.select().from(fiscalInvoicesTable)
    .where(and(
      eq(fiscalInvoicesTable.id, invoiceId),
      eq(fiscalInvoicesTable.userId, userId),
    ))
    .limit(1);
  if (!invoice || !(
    invoice.status === "rejected" ||
    invoice.status === "queued" && !invoice.providerNoteId
  )) return;
  const [config] = await db.select().from(fiscalSettingsTable)
    .where(and(
      eq(fiscalSettingsTable.userId, userId),
      eq(fiscalSettingsTable.enabled, true),
    ))
    .limit(1);
  if (!config?.providerCompanyId || !config.certificateValidUntil || config.certificateValidUntil <= new Date()) return;
  await submitFiscalService(userId, config, {
    appointmentId: invoice.appointmentId,
    queueEntryId: invoice.queueEntryId,
    serviceName: invoice.serviceName,
    servicePrice: invoice.servicePrice,
    completedAt: invoice.completedAt,
    reference: invoice.reference,
  });
}

async function refreshInvoiceStatus(invoice: typeof fiscalInvoicesTable.$inferSelect) {
  if (!invoice.providerNoteId || !["queued", "pending", "cancelling"].includes(invoice.status)) return invoice;
  try {
    const provider = await getFiscalInvoice(invoice.providerNoteId, invoice.environment as "producao" | "homologacao");
    const [updated] = await db.update(fiscalInvoicesTable).set({
      status: mapProviderStatus(provider.status),
      invoiceNumber: provider.numero_nfse ?? invoice.invoiceNumber,
      accessKey: provider.chave_acesso ?? invoice.accessKey,
      errorCode: provider.erro_codigo ?? null,
      errorMessage: provider.erros?.map((item) => item.descricao).filter(Boolean).join("; ") ?? null,
      authorizedAt: provider.autorizada_em ? new Date(provider.autorizada_em) : invoice.authorizedAt,
      updatedAt: new Date(),
    }).where(eq(fiscalInvoicesTable.id, invoice.id)).returning();
    if (invoice.environment === "homologacao" && provider.status === "autorizada") {
      await db.update(fiscalSettingsTable).set({ homologationVerified: true, updatedAt: new Date() })
        .where(eq(fiscalSettingsTable.userId, invoice.userId));
    }
    return updated ?? invoice;
  } catch {
    return invoice;
  }
}

router.get("/fiscal/settings", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const [settings] = await db.select().from(fiscalSettingsTable)
    .where(eq(fiscalSettingsTable.userId, userId))
    .limit(1);
  res.json(safeFiscalSettings(settings));
});

router.put("/fiscal/settings", requireActiveAuth, async (req, res): Promise<void> => {
  if (!isValidSettingsBody(req.body)) {
    res.status(400).json({ error: "Confira os dados fiscais, a série e o código nacional do serviço." });
    return;
  }
  const userId = req.session.userId!;
  const [existing] = await db.select().from(fiscalSettingsTable)
    .where(eq(fiscalSettingsTable.userId, userId))
    .limit(1);
  const cnpj = digits(req.body.cnpj);
  const municipalityCodeIbge = req.body.municipalityCodeIbge;
  const dpsSeries = req.body.dpsSeries;
  if (existing?.providerCompanyId && (
    existing.cnpj !== cnpj ||
    existing.dpsSeries !== dpsSeries ||
    existing.firstProductionDpsNumber !== Number(req.body.firstProductionDpsNumber) ||
    existing.legalName !== req.body.legalName.trim() ||
    existing.municipalityCodeIbge !== municipalityCodeIbge ||
    existing.simpleNationalOption !== Number(req.body.simpleNationalOption) ||
    existing.simpleNationalTaxRule !== (Number(req.body.simpleNationalOption) === 3 ? Number(req.body.simpleNationalTaxRule) : null) ||
    existing.specialTaxRegime !== Number(req.body.specialTaxRegime) ||
    existing.municipalRegistration !== (text(req.body.municipalRegistration, 15))
  )) {
    res.status(409).json({ error: "CNPJ e série não podem ser alterados depois do cadastro no provedor fiscal." });
    return;
  }
  const values = {
    userId,
    cnpj,
    legalName: text(req.body.legalName, 150)!,
    municipalityCodeIbge,
    municipalRegistration: text(req.body.municipalRegistration, 15),
    simpleNationalOption: Number(req.body.simpleNationalOption),
    simpleNationalTaxRule: Number(req.body.simpleNationalOption) === 3 ? Number(req.body.simpleNationalTaxRule) : null,
    specialTaxRegime: Number(req.body.specialTaxRegime),
    dpsSeries,
    firstProductionDpsNumber: Number(req.body.firstProductionDpsNumber),
    nationalTaxCode: digits(req.body.nationalTaxCode),
    serviceDescription: text(req.body.serviceDescription, 1500)!,
    issTaxable: Number(req.body.issTaxable),
    issWithheld: req.body.issWithheld,
    issRate: decimal(req.body.issRate, 100),
    estimatedTaxes: req.body.estimatedTaxes ?? null,
  };
  const [saved] = existing
    ? await db.update(fiscalSettingsTable).set({ ...values, updatedAt: new Date() })
      .where(eq(fiscalSettingsTable.userId, userId)).returning()
    : await db.insert(fiscalSettingsTable).values(values).returning();
  res.json(safeFiscalSettings(saved));
});

router.post("/fiscal/check-city", requireActiveAuth, async (req, res): Promise<void> => {
  const code = typeof req.body?.municipalityCodeIbge === "string" ? req.body.municipalityCodeIbge : "";
  if (!/^\d{7}$/.test(code)) {
    res.status(400).json({ error: "Informe o código IBGE de 7 dígitos." });
    return;
  }
  try {
    const result = await checkFiscalMunicipality(code);
    const userId = req.session.userId!;
    await db.update(fiscalSettingsTable).set({
      providerMunicipalityName: result.nome,
      providerMunicipalityUf: result.uf,
      municipalityCovered: result.padrao_nacional,
      updatedAt: new Date(),
    }).where(and(
      eq(fiscalSettingsTable.userId, userId),
      eq(fiscalSettingsTable.municipalityCodeIbge, code),
    ));
    res.json(result);
  } catch (error) {
    const normalized = normalizeFiscalError(error);
    res.status(error instanceof FiscalApiError ? error.status : 503).json({
      error: normalized.message,
      code: normalized.code,
    });
  }
});

router.post("/fiscal/certificate", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const fileName = text(req.body?.fileName, 100);
  const fileBase64 = typeof req.body?.fileBase64 === "string" ? req.body.fileBase64 : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!fileName || !/\.(pfx|p12)$/i.test(fileName) || !fileBase64 || fileBase64.length > 140_000 || password.length > 256) {
    res.status(400).json({ error: "Envie um certificado .pfx/.p12 de até 100 KB e informe a senha se o arquivo tiver uma." });
    return;
  }
  const [settings] = await db.select().from(fiscalSettingsTable)
    .where(eq(fiscalSettingsTable.userId, userId)).limit(1);
  if (!settings) {
    res.status(409).json({ error: "Salve os dados fiscais antes de enviar o certificado." });
    return;
  }
  try {
    const result = await uploadFiscalCertificate({ fileName, fileBase64, password });
    const expectedRoot = settings.cnpj.slice(0, 8);
    if (result.cnpj_raiz !== expectedRoot) {
      res.status(422).json({ error: "O CNPJ do certificado não corresponde ao CNPJ cadastrado." });
      return;
    }
    await db.update(fiscalSettingsTable).set({
      certificateValidUntil: new Date(result.valido_ate),
      updatedAt: new Date(),
    }).where(eq(fiscalSettingsTable.userId, userId));
    res.json({ certificatePresent: true, validUntil: result.valido_ate });
  } catch (error) {
    const normalized = normalizeFiscalError(error);
    res.status(error instanceof FiscalApiError ? error.status : 503).json({
      error: normalized.message,
      code: normalized.code,
    });
  }
});

router.post("/fiscal/register-company", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const [settings] = await db.select().from(fiscalSettingsTable)
    .where(eq(fiscalSettingsTable.userId, userId)).limit(1);
  if (!settings) {
    res.status(409).json({ error: "Cadastre os dados fiscais primeiro." });
    return;
  }
  if (settings.providerCompanyId) {
    res.json(safeFiscalSettings(settings));
    return;
  }
  if (!settings.certificateValidUntil || settings.certificateValidUntil <= new Date()) {
    res.status(409).json({ error: "Envie um certificado A1 válido antes de cadastrar a empresa." });
    return;
  }
  if (settings.environment !== "producao" && settings.environment !== "homologacao") {
    res.status(409).json({ error: "Selecione um ambiente fiscal válido antes de cadastrar a empresa." });
    return;
  }
  try {
    const city = await checkFiscalMunicipality(settings.municipalityCodeIbge);
    if (city.padrao_nacional === null) {
      res.status(409).json({ error: "A cobertura do município não foi confirmada. Tente novamente mais tarde." });
      return;
    }
    if (city.padrao_nacional === false && !(
      settings.simpleNationalOption === 2 ||
      settings.simpleNationalOption === 3 && settings.simpleNationalTaxRule === 1
    )) {
      res.status(422).json({ error: "A FiscalAPI só documenta exceção para MEI e ME/EPP com ISS pelo Simples neste município." });
      return;
    }
    const created = await createFiscalCompany({
      ...settings,
      environment: settings.environment as "producao" | "homologacao",
    });
    if (created.verificada === false) {
      res.status(409).json({ error: "A FiscalAPI não confirmou a titularidade do CNPJ. Confira o certificado A1 e tente novamente." });
      return;
    }
    const [saved] = await db.update(fiscalSettingsTable).set({
      providerCompanyId: created.id,
      providerMunicipalityName: city.nome,
      providerMunicipalityUf: city.uf,
      municipalityCovered: city.padrao_nacional,
      updatedAt: new Date(),
    }).where(eq(fiscalSettingsTable.userId, userId)).returning();
    res.json(safeFiscalSettings(saved));
  } catch (error) {
    const normalized = normalizeFiscalError(error);
    res.status(error instanceof FiscalApiError ? error.status : 503).json({
      error: normalized.message,
      code: normalized.code,
    });
  }
});

router.post("/fiscal/activate", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const environment = req.body?.environment;
  const enabled = req.body?.enabled;
  if (!["homologacao", "producao"].includes(environment) || typeof enabled !== "boolean") {
    res.status(400).json({ error: "Ambiente ou estado de emissão inválido." });
    return;
  }
  if (environment === "producao" && req.body?.confirmProduction !== true) {
    res.status(400).json({ error: "A ativação em produção exige confirmação explícita." });
    return;
  }
  const [settings] = await db.select().from(fiscalSettingsTable)
    .where(eq(fiscalSettingsTable.userId, userId)).limit(1);
  if (!settings?.providerCompanyId || !settings.certificateValidUntil || settings.certificateValidUntil <= new Date()) {
    res.status(409).json({ error: "Conclua o cadastro da empresa e envie um certificado A1 vigente antes de ativar." });
    return;
  }
  if (settings.municipalityCovered === null) {
    res.status(409).json({ error: "Confirme a cobertura do município antes de ativar." });
    return;
  }
  if (enabled && environment === "producao" && !settings.homologationVerified) {
    res.status(409).json({ error: "Emita e autorize uma NFS-e de homologação antes de ativar a produção." });
    return;
  }
  if (enabled && settings.simpleNationalOption === 3 && !settings.estimatedTaxes?.simpleApproxPercent) {
    res.status(409).json({ error: "Informe o percentual aproximado de tributos com seu contador." });
    return;
  }
  if (enabled && settings.simpleNationalOption === 1 && !(
    settings.estimatedTaxes?.federal &&
    settings.estimatedTaxes?.state &&
    settings.estimatedTaxes?.municipal
  )) {
    res.status(409).json({ error: "Informe os percentuais de tributos com seu contador." });
    return;
  }
  if (enabled && settings.issWithheld && !settings.issRate) {
    res.status(409).json({ error: "Informe a alíquota do ISS retido com seu contador." });
    return;
  }
  if (enabled && (
    settings.simpleNationalOption === 1 ||
    settings.simpleNationalOption === 3 && settings.simpleNationalTaxRule !== 1
  ) && !settings.issRate) {
    res.status(409).json({ error: "Informe a alíquota do ISS com seu contador." });
    return;
  }
  if (enabled && settings.municipalityCovered === false && !(
    settings.simpleNationalOption === 2 ||
    settings.simpleNationalOption === 3 && settings.simpleNationalTaxRule === 1
  )) {
    res.status(422).json({ error: "A FiscalAPI só documenta exceção para MEI e ME/EPP com ISS pelo Simples neste município." });
    return;
  }
  const [updated] = await db.update(fiscalSettingsTable).set({
    environment,
    enabled,
    updatedAt: new Date(),
  }).where(eq(fiscalSettingsTable.userId, userId)).returning();
  res.json(safeFiscalSettings(updated));
});

router.get("/fiscal/invoices", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  let invoices = await db.select().from(fiscalInvoicesTable)
    .where(eq(fiscalInvoicesTable.userId, userId))
    .orderBy(desc(fiscalInvoicesTable.createdAt))
    .limit(50);
  const stuck = invoices
    .filter((invoice) => invoice.status === "queued" && !invoice.providerNoteId)
    .slice(-5);
  for (const invoice of stuck) await retryFiscalInvoice(userId, invoice.id);
  if (stuck.length > 0) {
    invoices = await db.select().from(fiscalInvoicesTable)
      .where(eq(fiscalInvoicesTable.userId, userId))
      .orderBy(desc(fiscalInvoicesTable.createdAt))
      .limit(50);
  }
  const active = invoices
    .filter((invoice) => invoice.providerNoteId && ["queued", "pending", "cancelling"].includes(invoice.status))
    .slice(-5);
  const refreshed = await Promise.all(active.map(refreshInvoiceStatus));
  const byId = new Map(refreshed.map((invoice) => [invoice.id, invoice]));
  res.json(invoices.map((invoice) => byId.get(invoice.id) ?? invoice));
});

router.post("/fiscal/appointments/:id/issue", requireActiveAuth, async (req, res): Promise<void> => {
  const appointmentId = Number(req.params.id);
  if (!Number.isSafeInteger(appointmentId) || appointmentId < 1) {
    res.status(400).json({ error: "Agendamento inválido." });
    return;
  }
  const userId = req.session.userId!;
  const [appointment] = await db.select({ id: appointmentsTable.id, status: appointmentsTable.status })
    .from(appointmentsTable)
    .where(and(eq(appointmentsTable.id, appointmentId), eq(appointmentsTable.userId, userId)))
    .limit(1);
  if (!appointment || appointment.status !== "completed") {
    res.status(409).json({ error: "A NFS-e só pode ser emitida para um atendimento concluído." });
    return;
  }
  await submitInvoice(userId, appointmentId);
  const [invoice] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.userId, userId), eq(fiscalInvoicesTable.appointmentId, appointmentId)))
    .limit(1);
  if (!invoice) {
    res.status(409).json({ error: "Ative a emissão fiscal nas configurações antes de emitir." });
    return;
  }
  res.json(await refreshInvoiceStatus(invoice));
});

router.post("/fiscal/queue/:id/issue", requireActiveAuth, async (req, res): Promise<void> => {
  const queueEntryId = Number(req.params.id);
  if (!Number.isSafeInteger(queueEntryId) || queueEntryId < 1) {
    res.status(400).json({ error: "Atendimento avulso inválido." });
    return;
  }
  const userId = req.session.userId!;
  const [entry] = await db.select().from(queueTable)
    .where(and(
      eq(queueTable.id, queueEntryId),
      eq(queueTable.userId, userId),
      eq(queueTable.status, "completed"),
    ))
    .limit(1);
  if (!entry || entry.appointmentId !== null) {
    res.status(409).json({ error: "A NFS-e só pode ser emitida para um atendimento avulso concluído." });
    return;
  }
  await submitQueueInvoice(userId, queueEntryId, entry);
  const [invoice] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.userId, userId), eq(fiscalInvoicesTable.queueEntryId, queueEntryId)))
    .limit(1);
  if (!invoice) {
    res.status(409).json({ error: "Ative a emissão fiscal nas configurações antes de emitir." });
    return;
  }
  res.json(await refreshInvoiceStatus(invoice));
});

router.post("/fiscal/invoices/:id/retry", requireActiveAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "NFS-e inválida." });
    return;
  }
  const userId = req.session.userId!;
  const [invoice] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.id, id), eq(fiscalInvoicesTable.userId, userId)))
    .limit(1);
  if (!invoice) {
    res.status(404).json({ error: "NFS-e não encontrada." });
    return;
  }
  if (!(invoice.status === "rejected" || invoice.status === "queued" && !invoice.providerNoteId)) {
    res.status(409).json({ error: "Somente NFS-e rejeitadas ou pendentes de envio podem ser reenviadas." });
    return;
  }
  const [settings] = await db.select().from(fiscalSettingsTable)
    .where(and(eq(fiscalSettingsTable.userId, userId), eq(fiscalSettingsTable.enabled, true)))
    .limit(1);
  if (!settings?.providerCompanyId || !settings.certificateValidUntil || settings.certificateValidUntil <= new Date()) {
    res.status(409).json({ error: "Ative a emissão fiscal e atualize o certificado antes de tentar novamente." });
    return;
  }
  if (settings.environment !== invoice.environment) {
    res.status(409).json({ error: "Esta NFS-e pertence a outro ambiente fiscal. Não altere o ambiente para reenviá-la." });
    return;
  }
  await retryFiscalInvoice(userId, id);
  const [updated] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.id, id), eq(fiscalInvoicesTable.userId, userId)))
    .limit(1);
  res.json(await refreshInvoiceStatus(updated ?? invoice));
});

router.get("/fiscal/invoices/:id/pdf", requireActiveAuth, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const userId = req.session.userId!;
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Nota fiscal inválida." });
    return;
  }
  const [invoice] = await db.select().from(fiscalInvoicesTable)
    .where(and(eq(fiscalInvoicesTable.id, id), eq(fiscalInvoicesTable.userId, userId)))
    .limit(1);
  if (!invoice?.providerNoteId || invoice.status !== "authorized") {
    res.status(409).json({ error: "O DANFSe estará disponível após a autorização da nota." });
    return;
  }
  try {
    const response = await getFiscalInvoicePdf(invoice.providerNoteId, invoice.environment as "producao" | "homologacao");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="nfse-${invoice.invoiceNumber ?? invoice.id}.pdf"`);
    res.send(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    const normalized = normalizeFiscalError(error);
    res.status(error instanceof FiscalApiError ? error.status : 503).json({ error: normalized.message });
  }
});

export { submitInvoice, submitQueueInvoice };
export default router;
