export function canRedeemPointsOnService(servicePrice: number, pointsValue: number): boolean {
  return Number.isFinite(servicePrice) &&
    Number.isFinite(pointsValue) &&
    servicePrice > 0 &&
    pointsValue > 0 &&
    servicePrice <= pointsValue;
}

export function hasAdditionalPaidServiceAbovePoints(
  selectedServices: Array<{ serviceId: number; price: number; redeemed?: boolean }>,
  redemptionServiceId: number,
  pointsValue: number,
): boolean {
  return selectedServices.some((service) =>
    service.serviceId !== redemptionServiceId &&
    service.redeemed !== true &&
    Number.isFinite(service.price) &&
    service.price > pointsValue,
  );
}

export function hasAvailableRedemptionPair(
  services: Array<{ serviceId: number; price: number }>,
  pointsValue: number,
  excludedPairs: Array<[number, number]> = [],
): boolean {
  return services.some((targetService) =>
    canRedeemPointsOnService(targetService.price, pointsValue) &&
    services.some((paidService) =>
      paidService.serviceId !== targetService.serviceId &&
      Number.isFinite(paidService.price) &&
      paidService.price > pointsValue &&
      !excludedPairs.some(([firstId, secondId]) =>
        (firstId === targetService.serviceId && secondId === paidService.serviceId) ||
        (firstId === paidService.serviceId && secondId === targetService.serviceId)
      )
    )
  );
}
