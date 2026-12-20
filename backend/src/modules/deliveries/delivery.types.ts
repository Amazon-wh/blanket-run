import type { DeliveryStatus, ItemType } from '../../types/common.types';

export interface DeliveryRecord {
  deliveryId: string;
  reservationId: string;
  requestId: string;
  centerId: string;
  shelterId: string;
  volunteerId: string;
  bundleId?: string;
  itemType: ItemType;
  quantity: number;
  deliveredQuantity?: number;
  remainingQuantity?: number;
  status: DeliveryStatus;
  custodyVolunteerId?: string;
  scannedQrTokenId?: string;
  pickedUpAt?: string;
  pickedUpBy?: string;
  deliveredAt?: string;
  confirmedBy?: string;
  completionNotes?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PickupDeliveryInput {
  qrTokenId?: string;
}

export interface CompleteDeliveryInput {
  receivedQuantity: number;
  notes?: string;
}
