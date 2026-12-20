import type {
  DonationStatus,
  FulfilmentMethod,
  GeoPoint,
  ItemCondition,
  ItemType,
} from '../../types/common.types';

export interface DonationItem {
  itemType: ItemType;
  quantity: number;
  condition: ItemCondition;
}

export interface DonationPhotoRef {
  objectKey: string;
  contentType?: string;
}

export interface DonationOverview {
  summary: string;
  language: 'en' | 'hi';
}

export interface DonationRecord {
  donationId: string;
  donorId: string;
  items: DonationItem[];
  fulfilmentMethod: FulfilmentMethod;
  pickupLocation?: GeoPoint;
  pickupLabel?: string;
  photos?: DonationPhotoRef[];
  photoOverview?: DonationOverview;
  photoOverviewLanguage?: DonationOverview['language'];
  notes?: string;
  status: DonationStatus;
  centerId?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  acceptedItems?: DonationItem[];
  rejectedItems?: Array<{ itemType: ItemType; quantity: number; reason?: string }>;
  verificationNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDonationInput {
  items: DonationItem[];
  fulfilmentMethod: FulfilmentMethod;
  pickupLocation?: GeoPoint;
  pickupLabel?: string;
  photos: DonationPhotoRef[];
  photoOverviewLanguage?: DonationOverview['language'];
  notes?: string;
}

export interface VerifyDonationInput {
  centerId: string;
  acceptedItems: DonationItem[];
  rejectedItems: Array<{ itemType: ItemType; quantity: number; reason?: string }>;
  verificationNotes?: string;
}

export interface UpdateDonationStatusInput {
  status: DonationStatus;
  centerId?: string;
  reason?: string;
}
