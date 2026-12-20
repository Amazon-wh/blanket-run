export type Role =
  | 'DONOR'
  | 'CENTRE_OPERATOR'
  | 'SHELTER_OPERATOR'
  | 'VOLUNTEER'
  | 'ADMIN';

export type ItemType = 'BLANKET' | 'JACKET';

export type ItemCondition = 'NEW' | 'GOOD' | 'FAIR';

export type FulfilmentMethod = 'PICKUP' | 'DROPOFF';

export type UrgencyLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface UserProfile {
  userId: string;
  name: string;
  email: string;
  role: Role;
  centerId?: string | null;
  shelterId?: string | null;
  volunteerId?: string | null;
}

export type DonationStatus =
  | 'CREATED'
  | 'PICKUP_SCHEDULED'
  | 'COLLECTED'
  | 'DROPPED_OFF'
  | 'VERIFIED'
  | 'REJECTED'
  | 'ADDED_TO_INVENTORY';

export interface DonationItem {
  itemType: ItemType;
  quantity: number;
  condition: ItemCondition;
}

export interface DonationEvent {
  eventId: string;
  status: DonationStatus;
  timestamp: string;
  actorId?: string;
  notes?: string;
}

export interface DonationPhotoOverview {
  summary: string;
  language: 'en' | 'hi';
  sample?: boolean;
}

export interface Donation {
  donationId: string;
  donorId: string;
  donorName?: string;
  centerId?: string;
  items: DonationItem[];
  verifiedItems?: DonationItem[];
  fulfilmentMethod: FulfilmentMethod;
  pickupLocation?: GeoPoint;
  pickupLabel?: string;
  photoKeys?: string[];
  photoOverview?: DonationPhotoOverview;
  notes?: string;
  status: DonationStatus;
  events?: DonationEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface UploadUrlRequest {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileSizeBytes: number;
}

export interface UploadUrlResponse {
  uploadUrl: string;
  objectKey: string;
  expiresInSeconds: number;
  requiredHeaders?: Record<string, string>;
}

export interface CreateDonationPayload {
  items: DonationItem[];
  fulfilmentMethod: FulfilmentMethod;
  pickupLocation?: GeoPoint;
  pickupLabel?: string;
  photoKeys: string[];
  photoOverviewLanguage?: DonationPhotoOverview['language'];
  notes?: string;
}

export interface VerifyDonationPayload {
  centerId: string;
  decision: 'ACCEPT' | 'REJECT';
  verifiedItems: DonationItem[];
  notes?: string;
}

export interface InventoryAggregate {
  itemType: ItemType;
  totalReceived: number;
  available: number;
  reserved: number;
  pickedUp: number;
  delivered: number;
  updatedAt: string;
}

export type StockAdjustmentReason =
  | 'VERIFIED_DONATION'
  | 'DAMAGED'
  | 'AUDIT_ADJUSTMENT';

export interface AdjustStockPayload {
  itemType: ItemType;
  delta: number;
  reason: StockAdjustmentReason;
  referenceId?: string;
}

export interface CentreProfile {
  centerId: string;
  name: string;
  address?: string;
  location: GeoPoint;
  geohash?: string;
  distanceKm?: number;
  inventory?: Partial<Record<ItemType, InventoryAggregate>>;
}

export type BundleStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'PICKED_UP'
  | 'DELIVERED'
  | 'CANCELLED';

export interface Bundle {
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

export interface CreateBundlePayload {
  centerId: string;
  itemType: ItemType;
  quantity: number;
  donationId?: string;
}

export type RequestStatus =
  | 'OPEN'
  | 'PARTIALLY_ALLOCATED'
  | 'FULLY_ALLOCATED'
  | 'IN_PROGRESS'
  | 'FULFILLED'
  | 'ON_HOLD'
  | 'CANCELLED';

export interface ShelterProfile {
  shelterId: string;
  name: string;
  address?: string;
  location: GeoPoint;
  capacity?: number;
}

export interface ShelterRequest {
  requestId: string;
  shelterId: string;
  shelterName?: string;
  emergencyReason?: string;
  items?: Array<{
    itemType: ItemType;
    requestedQuantity: number;
    allocatedQuantity: number;
    fulfilledQuantity: number;
  }>;
  itemType: ItemType;
  quantity: number;
  allocatedQuantity: number;
  deliveredQuantity: number;
  urgency: UrgencyLevel;
  status: RequestStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRequestPayload {
  itemType: ItemType;
  quantity: number;
  urgency: UrgencyLevel;
  notes?: string;
}

export interface UpdateRequestPayload {
  quantity?: number;
  urgency?: UrgencyLevel;
  notes?: string;
}

/** Alias matching PLAN.MD phase-0 naming while preserving ShelterRequest clarity */
export type Request = ShelterRequest;

export type VolunteerStatus = 'AVAILABLE' | 'BUSY' | 'OFFLINE';

export interface VolunteerProfile {
  volunteerId: string;
  name: string;
  status: VolunteerStatus;
  vehicleType: string;
  capacityUnits: number;
  location?: GeoPoint;
  geohash?: string;
  distanceKm?: number;
}

export type ReservationStatus =
  | 'ACTIVE'
  | 'CONFIRMED'
  | 'PICKED_UP'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface Reservation {
  reservationId: string;
  deliveryId: string;
  centerId: string;
  volunteerId: string;
  requestId: string;
  bundleId?: string;
  itemType: ItemType;
  quantity: number;
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string;
}

export type DeliveryStatus =
  | 'ASSIGNED'
  | 'PICKUP_PENDING'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'EXCEPTION'
  | 'CANCELLED'
  | 'EXPIRED';

export interface DeliveryStop {
  name: string;
  location: GeoPoint;
}

export interface DeliveryRoute {
  pickupStop?: DeliveryStop;
  dropoffStop?: DeliveryStop;
}

export interface Delivery extends DeliveryRoute {
  deliveryId: string;
  reservationId: string;
  requestId: string;
  centerId: string;
  shelterId: string;
  volunteerId: string;
  bundleId?: string;
  itemType: ItemType;
  quantity: number;
  deliveredQuantity: number;
  remainingQuantity: number;
  expiresAt: string;
  reallocationRequired?: boolean;
  pendingReceipt?: { receiptId: string; reportedQuantity: number; reportedAt: string; notes?: string };
  status: DeliveryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface TaskOffer extends DeliveryRoute {
  centerId: string;
  centerName: string;
  requestId: string;
  shelterId: string;
  shelterName: string;
  itemType: ItemType;
  quantity: number;
  bundleId?: string;
  urgency: string;
}

export interface ReceiptInput {
  deliveredQuantity: number;
  receiptId?: string;
  notes?: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INSUFFICIENT_INVENTORY'
  | 'ALREADY_SCANNED'
  | 'STATE_CONFLICT'
  | 'INVALID_TRANSITION'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | string;

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}
