export type LoyaltyRedemptionServicePrice = {
  serviceId: number;
  price: number;
};

export function validateLoyaltyRedemptionSelection(input: {
  pointsRedeemed: number;
  redemptionServiceIds?: number[];
  selectedServiceIds: number[];
  servicePrices: LoyaltyRedemptionServicePrice[];
  discountAmount: number;
  availablePointsValue: number;
  pointsPerRedemptionUnit: number;
}): string | null {
  if (input.pointsRedeemed <= 0) {
    return !input.redemptionServiceIds?.length
      ? null
      : "Não é possível selecionar serviços de resgate sem usar pontos.";
  }
  if (!Number.isFinite(input.discountAmount) || input.discountAmount <= 0) {
    return "Os pontos precisam valer pelo menos R$ 1,00 para serem usados.";
  }
  if (!Number.isFinite(input.availablePointsValue) || input.availablePointsValue <= 0) {
    return "O saldo não tem pontos suficientes para resgatar um serviço.";
  }
  if (!Number.isFinite(input.pointsPerRedemptionUnit) || input.pointsPerRedemptionUnit <= 0) {
    return "A configuração de resgate de pontos é inválida.";
  }

  const redemptionServiceIds = input.redemptionServiceIds ?? [];
  if (
    redemptionServiceIds.length === 0 ||
    redemptionServiceIds.some((serviceId) =>
      !Number.isInteger(serviceId) || !input.selectedServiceIds.includes(serviceId)
    ) ||
    new Set(redemptionServiceIds).size !== redemptionServiceIds.length
  ) {
    return "Escolha um serviço válido antes de usar os pontos.";
  }

  const redemptionServices = redemptionServiceIds.map((serviceId) =>
    input.servicePrices.find((service) => service.serviceId === serviceId)
  );
  if (redemptionServices.some((service) =>
    !service ||
    !Number.isFinite(service.price) ||
    service.price <= 0 ||
    service.price > input.availablePointsValue
  )) {
    return "Cada serviço resgatado precisa custar no máximo o valor dos pontos disponíveis.";
  }

  const redemptionServiceTotal = redemptionServices.reduce(
    (total, service) => total + (service?.price ?? 0),
    0,
  );
  if (redemptionServiceTotal > input.availablePointsValue) {
    return "O valor total dos serviços resgatados supera o saldo de pontos disponível.";
  }
  if (input.discountAmount > redemptionServiceTotal) {
    return "O desconto não pode superar o valor total dos serviços resgatados.";
  }
  if (input.discountAmount + 0.000001 < redemptionServiceTotal) {
    return "Os pontos selecionados não cobrem o valor total dos serviços resgatados.";
  }
  const expectedPoints = Math.ceil(
    redemptionServiceTotal * input.pointsPerRedemptionUnit - 0.000001,
  );
  if (input.pointsRedeemed !== expectedPoints) {
    return "Use somente a quantidade de pontos necessária para pagar os serviços resgatados.";
  }

  const hasQualifyingPaidService = input.servicePrices.some((service) =>
    input.selectedServiceIds.includes(service.serviceId) &&
    !redemptionServiceIds.includes(service.serviceId) &&
    Number.isFinite(service.price) &&
    service.price > input.availablePointsValue
  );
  if (!hasQualifyingPaidService) {
    return "Adicione outro serviço pago que custe mais que o valor dos pontos para liberar o resgate.";
  }

  return null;
}
