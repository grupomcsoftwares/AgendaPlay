export type LoyaltyRedemptionServicePrice = {
  serviceId: number;
  price: number;
};

export function validateLoyaltyRedemptionSelection(input: {
  pointsRedeemed: number;
  redemptionServiceId?: number;
  selectedServiceIds: number[];
  servicePrices: LoyaltyRedemptionServicePrice[];
  discountAmount: number;
  availablePointsValue: number;
  pointsPerRedemptionUnit: number;
}): string | null {
  if (input.pointsRedeemed <= 0) {
    return input.redemptionServiceId == null
      ? null
      : "Não é possível selecionar um serviço de resgate sem usar pontos.";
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

  const redemptionServiceId = input.redemptionServiceId;
  if (
    !Number.isInteger(redemptionServiceId) ||
    redemptionServiceId == null ||
    !input.selectedServiceIds.includes(redemptionServiceId)
  ) {
    return "Escolha um serviço válido antes de usar os pontos.";
  }

  const redemptionService = input.servicePrices.find(
    (service) => service.serviceId === redemptionServiceId,
  );
  if (
    !redemptionService ||
    !Number.isFinite(redemptionService.price) ||
    redemptionService.price <= 0 ||
    redemptionService.price > input.availablePointsValue
  ) {
    return "O serviço resgatado precisa custar no máximo o valor dos pontos disponíveis.";
  }

  if (input.discountAmount > redemptionService.price) {
    return "O desconto não pode superar o valor do serviço resgatado.";
  }
  if (input.discountAmount + 0.000001 < redemptionService.price) {
    return "Os pontos selecionados não cobrem o valor do serviço resgatado.";
  }
  const expectedPoints = Math.ceil(
    redemptionService.price * input.pointsPerRedemptionUnit - 0.000001,
  );
  if (input.pointsRedeemed !== expectedPoints) {
    return "Use somente a quantidade de pontos necessária para pagar os serviços resgatados.";
  }

  const hasQualifyingPaidService = input.servicePrices.some((service) =>
    input.selectedServiceIds.includes(service.serviceId) &&
    service.serviceId !== redemptionServiceId &&
    Number.isFinite(service.price) &&
    service.price > input.availablePointsValue
  );
  if (!hasQualifyingPaidService) {
    return "Adicione outro serviço pago que custe mais que o valor dos pontos para liberar o resgate.";
  }

  return null;
}
