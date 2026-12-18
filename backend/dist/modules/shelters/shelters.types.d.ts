import type { ItemType, RequestStatus, RequestUrgency } from '../../types/common.types';
export interface ShelterContact {
    contactPerson?: string;
    phone?: string;
    email?: string;
}
export interface ShelterProfile {
    shelterId: string;
    operatorUserId: string;
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    geohash: string;
    contact?: ShelterContact;
    status: 'ACTIVE' | 'INACTIVE';
    createdAt: string;
    updatedAt: string;
}
export interface RequestLineItem {
    itemType: ItemType;
    requestedQuantity: number;
    allocatedQuantity: number;
    fulfilledQuantity: number;
    outstandingQuantity: number;
}
export interface ShelterRequestRecord {
    requestId: string;
    shelterId: string;
    createdBy: string;
    items: RequestLineItem[];
    itemTypes: ItemType[];
    urgency: RequestUrgency;
    status: RequestStatus;
    notes?: string;
    createdAt: string;
    updatedAt: string;
    cancelledAt?: string;
    cancelledBy?: string;
    cancellationReason?: string;
}
export interface CreateShelterInput {
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    contact?: ShelterContact;
    operatorUserId?: string;
}
export interface CreateRequestInput {
    items: Array<{
        itemType: ItemType;
        quantity: number;
    }>;
    urgency: RequestUrgency;
    notes?: string;
}
export interface UpdateRequestInput {
    items?: Array<{
        itemType: ItemType;
        quantity: number;
    }>;
    urgency?: RequestUrgency;
    notes?: string;
}
export interface CancelRequestInput {
    reason?: string;
}
