import type { RequestStatus } from '../../types/common.types';
import type { RequestLineItem } from './shelters.types';

export function isOpenForAllocation(status: RequestStatus) {
  return status === 'OPEN' || status === 'PARTIALLY_ALLOCATED';
}

export function statusFromRequestTotals(items: RequestLineItem[], prior: RequestStatus): RequestStatus {
  if (prior === 'CANCELLED' || prior === 'ON_HOLD') return prior;
  if (items.every((item) => item.allocatedQuantity === 0 && item.fulfilledQuantity >= item.requestedQuantity)) return 'FULFILLED';
  if (items.every((item) => item.outstandingQuantity === 0)) return 'FULLY_ALLOCATED';
  if (items.some((item) => item.allocatedQuantity > 0 || item.fulfilledQuantity > 0)) return 'PARTIALLY_ALLOCATED';
  return 'OPEN';
}
