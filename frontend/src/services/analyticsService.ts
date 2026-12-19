import type { ItemType } from '../types/domain';
import { apiClient } from './apiClient';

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

export async function getAnalyticsSnapshot(): Promise<AnalyticsSnapshot> {
  const response = await apiClient.get<{ data: AnalyticsSnapshot }>('/admin/analytics');
  return response.data;
}
