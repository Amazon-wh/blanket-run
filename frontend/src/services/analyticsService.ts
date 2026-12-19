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

export interface HeatmapBucket {
  geohash: string;
  quantity: number;
}

export async function getHeatmap() {
  const response = await apiClient.get<{ data: Record<'supply' | 'demand', HeatmapBucket[]> }>('/admin/analytics/heatmap');
  return response.data;
}

export function geohashBounds(hash: string): [[number, number], [number, number]] | null {
  if (!hash) return null;
  const latitude = [-90, 90];
  const longitude = [-180, 180];
  let even = true;
  for (const character of hash) {
    const value = '0123456789bcdefghjkmnpqrstuvwxyz'.indexOf(character);
    if (value < 0) return null;
    for (const bit of [16, 8, 4, 2, 1]) {
      const range = even ? longitude : latitude;
      range[value & bit ? 0 : 1] = (range[0] + range[1]) / 2;
      even = !even;
    }
  }
  return [[latitude[0], longitude[0]], [latitude[1], longitude[1]]];
}
