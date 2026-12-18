import type { BundleStatus, ItemType } from '../../types/common.types';

export interface BundleRecord {
  bundleId: string;
  centerId: string;
  donationId?: string;
  itemType: ItemType;
  quantity: number;
  status: BundleStatus;
  qrTokenId: string;
  createdAt: string;
  updatedAt: string;
}

export interface QrTokenPointerRecord {
  qrTokenId: string;
  bundleId: string;
  centerId: string;
  createdAt: string;
}

export interface CreateBundleInput {
  centerId: string;
  itemType: ItemType;
  quantity: number;
  donationId?: string;
}
