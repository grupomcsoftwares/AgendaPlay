import assert from "node:assert/strict";
import test from "node:test";
import { validateLoyaltyRedemptionSelection } from "./loyaltyRedemption.ts";

const selectedServiceIds = [10, 20];
const servicePrices = [
  { serviceId: 10, price: 5 },
  { serviceId: 20, price: 15 },
];

const validInput = {
  pointsRedeemed: 500,
  redemptionServiceIds: [10],
  selectedServiceIds,
  servicePrices,
  discountAmount: 5,
  availablePointsValue: 5,
  pointsPerRedemptionUnit: 100,
};

test("requires identified redemption services that are in the appointment", () => {
  assert.match(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      redemptionServiceIds: [],
      selectedServiceIds,
      servicePrices,
    }) ?? "",
    /serviço válido/i,
  );

  assert.match(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      redemptionServiceIds: [20],
      selectedServiceIds: [10],
    }) ?? "",
    /serviço válido/i,
  );
});

test("allows a target service costing exactly the points value", () => {
  assert.equal(validateLoyaltyRedemptionSelection(validInput), null);
});

test("rejects a redemption service priced above the points balance", () => {
  assert.match(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      servicePrices: [
        { serviceId: 10, price: 6 },
        { serviceId: 20, price: 15 },
      ],
    }) ?? "",
    /no máximo o valor dos pontos/i,
  );
});

test("requires another selected paid service to cost strictly more than the points", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      servicePrices: [{ serviceId: 10, price: 5 }],
    }),
    "Adicione outro serviço pago que custe mais que o valor dos pontos para liberar o resgate.",
  );
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      servicePrices: [
        { serviceId: 10, price: 5 },
        { serviceId: 20, price: 5 },
      ],
    }),
    "Adicione outro serviço pago que custe mais que o valor dos pontos para liberar o resgate.",
  );
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      servicePrices: [
        { serviceId: 10, price: 5 },
        { serviceId: 20, price: 10 },
      ],
      availablePointsValue: 10,
    }),
    "Adicione outro serviço pago que custe mais que o valor dos pontos para liberar o resgate.",
  );
});

test("does not require a redemption service when no points are spent", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      pointsRedeemed: 0,
      selectedServiceIds,
      servicePrices,
      discountAmount: 0,
      availablePointsValue: 0,
      pointsPerRedemptionUnit: 100,
    }),
    null,
  );
});

test("rejects points that do not yet convert to a one-real discount", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      pointsRedeemed: 50,
      discountAmount: 0,
    }),
    "Os pontos precisam valer pelo menos R$ 1,00 para serem usados.",
  );
});

test("rejects discounts greater than the value of the redemption services", () => {
  assert.match(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      discountAmount: 6,
    }) ?? "",
    /não pode superar o valor total/i,
  );
});

test("rejects points that do not fully cover the redemption service", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      discountAmount: 4,
    }),
    "Os pontos selecionados não cobrem o valor total dos serviços resgatados.",
  );
});

test("rejects spending more points than the selected services require", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      pointsRedeemed: 600,
    }),
    "Use somente a quantidade de pontos necessária para pagar os serviços resgatados.",
  );
});

test("allows multiple redeemed services within the points balance", () => {
  assert.equal(
    validateLoyaltyRedemptionSelection({
      ...validInput,
      redemptionServiceIds: [10, 11],
      selectedServiceIds: [10, 11, 20],
      servicePrices: [
        { serviceId: 10, price: 2 },
        { serviceId: 11, price: 3 },
        { serviceId: 20, price: 15 },
      ],
    }),
    null,
  );
});
