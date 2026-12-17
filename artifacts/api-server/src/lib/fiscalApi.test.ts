import test from "node:test";
import assert from "node:assert/strict";
import { buildFiscalInvoicePayload } from "./fiscalApi.ts";

const baseSettings = {
  cnpj: "11222333000181",
  legalName: "Barbearia Exemplo",
  municipalityCodeIbge: "3550308",
  municipalRegistration: null,
  simpleNationalOption: 2,
  simpleNationalTaxRule: null,
  specialTaxRegime: 0,
  dpsSeries: "00001",
  nationalTaxCode: "010701",
  serviceDescription: "Serviço de barbearia",
  issTaxable: 1,
  issWithheld: false,
  issRate: null,
  estimatedTaxes: null,
  environment: "homologacao",
};

test("builds a test invoice with a stable appointment reference and no customer document", () => {
  const payload = buildFiscalInvoicePayload(baseSettings, {
    id: 42,
    serviceName: "Corte",
    servicePrice: "35.00",
    completedAt: new Date("2026-12-17T02:30:00.000Z"),
  }, "company-1");

  assert.equal(payload.referencia, "agendaplay-42");
  assert.equal(payload.empresa_id, "company-1");
  assert.equal(payload.ambiente, "homologacao");
  assert.equal(payload.competencia, "2026-12-16");
  assert.deepEqual(payload.tomador, { tipo: "nao_identificado" });
  assert.equal(payload.servico.codigo_tributacao_nacional, "010701");
  assert.equal(payload.valores.valor_servico, "35.00");
  assert.deepEqual(payload.valores.iss, { tributacao: 1, retido: false });
});

test("uses the declared Simples tax percent and only sends ISS rate when required", () => {
  const payload = buildFiscalInvoicePayload({
    ...baseSettings,
    simpleNationalOption: 3,
    simpleNationalTaxRule: 1,
    estimatedTaxes: { simpleApproxPercent: "6.00" },
  }, {
    id: 7,
    serviceName: "Barba",
    servicePrice: "20",
    completedAt: new Date("2026-12-17T15:00:00.000Z"),
  }, "company-2");

  assert.equal(payload.valores.percentual_tributos_aproximado, "6.00");
  assert.deepEqual(payload.valores.iss, { tributacao: 1, retido: false });
});

test("rejects zero-priced services instead of emitting a zero-value fiscal document", () => {
  assert.throws(() => buildFiscalInvoicePayload(baseSettings, {
    id: 9,
    serviceName: "Cortesia",
    servicePrice: "0",
    completedAt: new Date(),
  }, "company-1"), /maior que zero/);
});
