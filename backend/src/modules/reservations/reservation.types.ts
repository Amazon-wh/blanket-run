import type { ItemType, ReservationStatus } from '../../types/common.types';

export interface ReservationRecord {
  reservationId: string;
  deliveryId: string;
  centerId: string;
  shelterId: string;
  requestId: string;
  volunteerId: string;
  bundleId?: string;
  itemType: ItemType;
  quantity: number;
  status: ReservationStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  ttl: number;
  confirmedAt?: string;
  confirmedBy?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  expiredAt?: string;
  pickedUpAt?: string;
  completedAt?: string;
}

export interface CreateReservationInput {
  centerId: string;
  itemType: ItemType;
  quantity: number;
  requestId: string;
  bundleId?: string;
  volunteerId?: string;
}

export interface CancelReservationInput {
  reason?: string;
}

export interface IdempotencyRecord {
  actorId: string;
  operation: string;
  key: string;
  requestFingerprint: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  reservationId: string;
  responseBody: Record<string, unknown>;
  createdAt: string;
  ttl: number;
}

export interface ExpiryResult {
  reservationId: string;
  expired: boolean;
  reason?: 'NOT_FOUND' | 'NOT_ACTIVE' | 'NOT_EXPIRED' | 'STATE_CONFLICT';
  releasedQuantity?: number;
}
