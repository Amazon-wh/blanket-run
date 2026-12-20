import type { ItemType, RequestUrgency } from '../../types/common.types';

export interface MapCentreMarker {
  centerId: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  geohash: string;
  status: 'ACTIVE' | 'INACTIVE';
  inventory: Array<{
    itemType: ItemType;
    available: number;
    reserved: number;
    pickedUp: number;
    delivered: number;
    totalReceived: number;
  }>;
}

export interface MapRequestMarker {
  requestId: string;
  shelterId: string;
  urgency: RequestUrgency;
  status: string;
  items: Array<{
    itemType: ItemType;
    requestedQuantity: number;
    allocatedQuantity: number;
    fulfilledQuantity: number;
    outstandingQuantity: number;
  }>;
  createdAt: string;
}

export interface AdminMapDataResponse {
  centres: MapCentreMarker[];
  openRequests: MapRequestMarker[];
  generatedAt: string;
}
