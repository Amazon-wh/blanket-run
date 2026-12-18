import type { ItemType, StockMovementType } from '../../types/common.types';
export interface CentreProfile {
    centerId: string;
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    geohash: string;
    status: 'ACTIVE' | 'INACTIVE';
    operatorUserIds?: string[];
    updatedAt: string;
}
export interface CentrePublicDto {
    centerId: string;
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    geohash: string;
    status: 'ACTIVE' | 'INACTIVE';
    updatedAt: string;
}
export interface CentreStockItem {
    centerId: string;
    itemType: ItemType;
    totalReceived: number;
    available: number;
    reserved: number;
    pickedUp: number;
    delivered: number;
    updatedAt: string;
}
export interface StockMovementRecord {
    movementId: string;
    centerId: string;
    itemType: ItemType;
    quantity: number;
    movementType: StockMovementType;
    sourceId: string;
    actorId: string;
    reason: string;
    createdAt: string;
}
export interface AddStockInput {
    itemType: ItemType;
    quantity: number;
    sourceType: 'DONATION' | 'ADJUSTMENT';
    sourceId: string;
    reason: string;
}
