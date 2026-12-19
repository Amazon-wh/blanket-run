import type { ItemType, RequestStatus } from '../../types/common.types';

export interface AnalyticsSnapshot {
  totals: {
    totalReceived: number;
    available: number;
    reserved: number;
    pickedUp: number;
    delivered: number;
  };
  requests: { open: number; fulfilled: number; total: number };
  medianAllocationTimeMinutes: number | null;
  medianDeliveryTimeMinutes: number | null;
  completionRate: number;
  unfulfilledDemand: Array<{ itemType: ItemType; quantity: number }>;
  demandIntelligence: Array<{
    itemType: ItemType;
    outstanding: number;
    available: number;
    incomingConfirmed: number;
    averageDailyConsumption: number;
    estimatedDaysRemaining: number;
    urgencyBand: 'CRITICAL' | 'HIGH' | 'NORMAL';
  }>;
  generatedAt: string;
}

export interface AnalyticsHeatmap {
  supply: Array<{ geohash: string; quantity: number }>;
  demand: Array<{ geohash: string; quantity: number }>;
}

export interface AnalyticsRequest {
  requestId?: string;
  createdAt?: string;
  status?: RequestStatus;
  items?: Array<{ itemType: ItemType; requestedQuantity?: number; outstandingQuantity?: number }>;
}

