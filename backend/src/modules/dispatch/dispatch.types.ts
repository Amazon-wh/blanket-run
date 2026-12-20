import type { ItemType } from '../../types/common.types';

export const PICKUP_WINDOW_MS = 10 * 60 * 1000;
export const DEFAULT_RADIUS_KM = 25;

export interface ClaimInput {
  centerId: string;
  requestId: string;
  itemType: ItemType;
  quantity: number;
  bundleId?: string;
  volunteerId?: string;
}

export interface Reservation {
  reservationId: string;
  deliveryId: string;
  centerId: string;
  shelterId: string;
  requestId: string;
  itemType: ItemType;
  bundleId: string;
  volunteerId: string;
  quantity: number;
  status: 'ACTIVE' | 'CONFIRMED' | 'PICKED_UP' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
}

export interface Receipt {
  receiptId: string;
  reportedQuantity: number;
  reportedAt: string;
  notes?: string;
}

export interface Delivery extends Omit<Reservation, 'status'> {
  status: 'ASSIGNED' | 'PICKUP_PENDING' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED' | 'EXPIRED';
  deliveredQuantity: number;
  remainingQuantity: number;
  pickedUpAt?: string;
  pendingReceipt?: Receipt;
  reallocationRequired?: boolean;
  lastReceipt?: Receipt & { receivedQuantity: number; receivedAt: string; receivedBy: string; receiptNotes?: string };
}

export interface ReceiptInput {
  deliveredQuantity: number;
  receiptId?: string;
  notes?: string;
}

export interface DeliveryStop {
  name: string;
  location: { latitude: number; longitude: number };
}

export interface DeliveryRoute {
  pickupStop?: DeliveryStop;
  dropoffStop?: DeliveryStop;
}

export function deliveryStop(site?: { name: string; latitude: number; longitude: number } | null): DeliveryStop | undefined {
  if (!site || !Number.isFinite(site.latitude) || !Number.isFinite(site.longitude) ||
    Math.abs(site.latitude) > 90 || Math.abs(site.longitude) > 180) return;
  return { name: site.name, location: { latitude: site.latitude, longitude: site.longitude } };
}

export interface TaskOffer extends Omit<ClaimInput, 'volunteerId'>, DeliveryRoute {
  centerName: string;
  shelterId: string;
  shelterName: string;
  urgency: string;
}
