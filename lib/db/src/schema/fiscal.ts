import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
  boolean,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type FiscalEstimatedTaxes = {
  simpleApproxPercent?: string;
  federal?: string;
  state?: string;
  municipal?: string;
};

export const fiscalSettingsTable = pgTable(
  "fiscal_settings",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    cnpj: text("cnpj").notNull(),
    legalName: text("legal_name").notNull(),
    municipalityCodeIbge: text("municipality_code_ibge").notNull(),
    municipalRegistration: text("municipal_registration"),
    simpleNationalOption: integer("simple_national_option").notNull(),
    simpleNationalTaxRule: integer("simple_national_tax_rule"),
    specialTaxRegime: integer("special_tax_regime").notNull().default(0),
    dpsSeries: text("dps_series").notNull(),
    firstProductionDpsNumber: integer("first_production_dps_number").notNull().default(1),
    nationalTaxCode: text("national_tax_code").notNull(),
    serviceDescription: text("service_description").notNull(),
    issTaxable: integer("iss_taxable").notNull().default(1),
    issWithheld: boolean("iss_withheld").notNull().default(false),
    issRate: numeric("iss_rate", { precision: 5, scale: 2 }),
    estimatedTaxes: jsonb("estimated_taxes").$type<FiscalEstimatedTaxes>(),
    providerCompanyId: text("provider_company_id").unique(),
    providerMunicipalityName: text("provider_municipality_name"),
    providerMunicipalityUf: text("provider_municipality_uf"),
    municipalityCovered: boolean("municipality_covered"),
    certificateValidUntil: timestamp("certificate_valid_until", { withTimezone: true }),
    environment: text("environment").notNull().default("homologacao"),
    homologationVerified: boolean("homologation_verified").notNull().default(false),
    enabled: boolean("enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("fiscal_settings_user_id_unique").on(table.userId)],
);

export const fiscalInvoicesTable = pgTable(
  "fiscal_invoices",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    appointmentId: integer("appointment_id"),
    queueEntryId: integer("queue_entry_id"),
    serviceName: text("service_name").notNull(),
    servicePrice: numeric("service_price", { precision: 10, scale: 2 }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
    reference: text("reference").notNull(),
    providerNoteId: text("provider_note_id"),
    environment: text("environment").notNull(),
    status: text("status").notNull().default("queued"),
    invoiceNumber: text("invoice_number"),
    accessKey: text("access_key"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    authorizedAt: timestamp("authorized_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("fiscal_invoices_appointment_id_unique").on(table.appointmentId),
    uniqueIndex("fiscal_invoices_queue_entry_id_unique").on(table.queueEntryId),
    uniqueIndex("fiscal_invoices_user_reference_unique").on(table.userId, table.reference),
    uniqueIndex("fiscal_invoices_provider_note_id_unique").on(table.providerNoteId),
  ],
);
