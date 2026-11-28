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
