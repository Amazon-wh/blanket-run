import { KeyBuilder } from '../../config/dynamodb';
import { mapNearbyBatches, searchNearby } from '../../routes/nearby';
import type { ItemType } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { haversineDistanceKm } from '../../utils/geo';
import type { BundleRecord } from '../bundles/bundles.types';
import type { CentreStockItem } from '../inventory/inventory.types';
import { isOpenForAllocation } from '../shelters/request-status';
import type { RequestLineItem, ShelterProfile } from '../shelters/shelters.types';
import { SheltersService } from '../shelters/shelters.service';
import type { VolunteerProfile } from '../volunteers/volunteers.types';
import { dispatchKeys } from './dispatch.repository';
import { DispatchService } from './dispatch.service';
import { DEFAULT_RADIUS_KM, deliveryStop, type TaskOffer } from './dispatch.types';

interface StockChoice { quantity: number; supply: number; bundleId?: string }

const urgencyScores = { CRITICAL: 1, HIGH: 0.75, MEDIUM: 0.5, LOW: 0.25 };

export class MatchingService {
  constructor(
    private readonly dispatch: DispatchService,
    private readonly shelters: SheltersService,
  ) {}

  private get repo() { return this.dispatch.repo; }

  private async choices(centerId: string, line: RequestLineItem): Promise<StockChoice[]> {
    const stock = await this.repo.get<CentreStockItem>(KeyBuilder.centreStock(centerId, line.itemType));
    if (!stock || stock.available <= 0) return [];
    const choices: StockChoice[] = [];
    const loose = stock.available - (stock.bundledQuantity ?? 0);
    if (loose > 0) choices.push({ quantity: 0, supply: loose });
    if (stock.bundledQuantity) {
      let cursor: Record<string, unknown> | undefined;
      do {
        const page = await this.repo.db.queryItems<BundleRecord & Record<string, unknown>>({
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
          ExpressionAttributeValues: { ':pk': `CENTER#${centerId}#BUNDLES`, ':prefix': 'BUNDLE#' },
          ExclusiveStartKey: cursor,
        });
        for (const bundle of page.items) {
          if (bundle.status === 'AVAILABLE' && bundle.itemType === line.itemType && bundle.quantity <= line.outstandingQuantity &&
              bundle.quantity <= (stock.bundledQuantity ?? 0)) {
            choices.push({ quantity: bundle.quantity, supply: bundle.quantity, bundleId: bundle.bundleId });
          }
        }
        cursor = page.lastEvaluatedKey;
      } while (cursor);
    }
    return choices;
  }

  private async candidates(shelter: ShelterProfile, line: RequestLineItem, radiusKm: number) {
    const { ranked } = await searchNearby(this.repo.db, { lat: shelter.latitude, lng: shelter.longitude, radiusKm }, 'centre');
    return mapNearbyBatches(ranked, async (centre) => ({ ...centre, choices: await this.choices(centre.id, line) }));
  }

  async recommend(input: { requestId: string; itemType?: ItemType; maxRadiusKm: number; limit: number; allowSplitAllocation?: boolean }) {
    const request = await this.dispatch.request(input.requestId);
    const line = input.itemType ? request.items.find((item) => item.itemType === input.itemType)
      : request.items.find((item) => item.outstandingQuantity > 0) ?? request.items[0];
    if (!line) throw ApiError.validationError('This item is not on the shelter request.');
    const response = { requestId: request.requestId, itemType: line.itemType, outstandingQuantity: line.outstandingQuantity, generatedAt: new Date().toISOString() };
    const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(request.shelterId));
    if (!shelter || shelter.status !== 'ACTIVE' || !isOpenForAllocation(request.status) || line.outstandingQuantity <= 0) {
      return { ...response, recommendations: [], splitRecommendation: [] };
    }
    const centres = await this.candidates(shelter, line, input.maxRadiusKm);
    const groups = await mapNearbyBatches(centres.filter((centre) => centre.choices.length > 0), async (centre) => {
      const { ranked } = await searchNearby(this.repo.db, {
        lat: centre.latitude, lng: centre.longitude, radiusKm: input.maxRadiusKm,
      }, 'volunteer', true);
      const eligible = await mapNearbyBatches(ranked, async (entry) => {
        const [profile, lock] = await Promise.all([
          this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(entry.id)),
          this.repo.get(dispatchKeys.volunteerLock(entry.id)),
        ]);
        if (!profile || profile.availability !== 'AVAILABLE' || !profile.geohash || lock) return [];
        const pickupDistance = haversineDistanceKm(profile, centre);
        if (pickupDistance > input.maxRadiusKm) return [];
        return centre.choices.flatMap((choice) => {
          const quantity = choice.bundleId ? choice.quantity : Math.min(choice.supply, line.outstandingQuantity, profile.carryingCapacity);
          if (quantity <= 0 || quantity > profile.carryingCapacity) return [];
          const distanceKm = pickupDistance + centre.distanceKm;
          const scoreBreakdown = {
            deliveryFeasibility: Math.max(0, 1 - distanceKm / (2 * input.maxRadiusKm)),
            urgency: urgencyScores[request.urgency],
            stockSuitability: Math.min(1, quantity / line.outstandingQuantity),
            volunteerSuitability: quantity / profile.carryingCapacity,
          };
          return [{
            score: 0.35 * scoreBreakdown.deliveryFeasibility + 0.30 * scoreBreakdown.urgency +
              0.20 * scoreBreakdown.stockSuitability + 0.15 * scoreBreakdown.volunteerSuitability,
            scoreBreakdown,
            allocations: [{
              centerId: centre.id, centerName: String(centre.row.name), allocatedQuantity: quantity,
              availableAtQueryTime: choice.supply, ...(choice.bundleId && { bundleId: choice.bundleId }),
            }],
            pickup: { latitude: centre.latitude, longitude: centre.longitude },
            origin: { latitude: profile.latitude, longitude: profile.longitude },
            destination: { latitude: shelter.latitude, longitude: shelter.longitude },
            volunteer: { volunteerId: profile.volunteerId, name: profile.name, vehicleType: profile.vehicleType, capacityUnits: profile.carryingCapacity },
            routeEstimate: { distanceKm: Math.round(distanceKm * 10) / 10, durationMinutes: Math.ceil(distanceKm * 2.4), source: 'HAVERSINE' },
          }];
        });
      });
      return eligible.flat();
    });
    const ranked = groups.flat().sort((a, b) => b.score - a.score ||
      a.routeEstimate.distanceKm - b.routeEstimate.distanceKm ||
      a.allocations[0].centerId.localeCompare(b.allocations[0].centerId) ||
      a.volunteer.volunteerId.localeCompare(b.volunteer.volunteerId) ||
      (a.allocations[0].bundleId ?? '').localeCompare(b.allocations[0].bundleId ?? ''));
    const recommendations = ranked.slice(0, input.limit).map((item, index) => ({ rank: index + 1, ...item }));
    const splitRecommendation: typeof ranked = [];
    if (input.allowSplitAllocation && !ranked.some(({ allocations }) => allocations[0].allocatedQuantity === line.outstandingQuantity)) {
      const usedCentres = new Set<string>();
      const usedVolunteers = new Set<string>();
      let remaining = line.outstandingQuantity;
      const candidates = [...ranked].sort((a, b) => b.allocations[0].allocatedQuantity - a.allocations[0].allocatedQuantity || b.score - a.score);
      for (const candidate of candidates) {
        const [allocation] = candidate.allocations;
        const { volunteerId } = candidate.volunteer;
        if (usedCentres.has(allocation.centerId) || usedVolunteers.has(volunteerId) ||
          (allocation.bundleId && allocation.allocatedQuantity > remaining)) continue;
        const allocatedQuantity = Math.min(remaining, allocation.allocatedQuantity);
        const scoreBreakdown = {
          ...candidate.scoreBreakdown,
          stockSuitability: allocatedQuantity / line.outstandingQuantity,
          volunteerSuitability: allocatedQuantity / candidate.volunteer.capacityUnits,
        };
        splitRecommendation.push({ ...candidate, scoreBreakdown,
          score: 0.35 * scoreBreakdown.deliveryFeasibility + 0.30 * scoreBreakdown.urgency +
            0.20 * scoreBreakdown.stockSuitability + 0.15 * scoreBreakdown.volunteerSuitability,
          allocations: [{ ...allocation, allocatedQuantity }],
        });
        usedCentres.add(allocation.centerId);
        usedVolunteers.add(volunteerId);
        remaining -= allocatedQuantity;
        if (!remaining || splitRecommendation.length === 5) break;
      }
      if (splitRecommendation.length < 2) splitRecommendation.length = 0;
    }
    return { ...response, recommendations, splitRecommendation };
  }

  async offers(volunteerId: string, limit: number, cursor?: string) {
    const [volunteer, lock] = await Promise.all([
      this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(volunteerId)),
      this.repo.get(dispatchKeys.volunteerLock(volunteerId)),
    ]);
    if (!volunteer || !volunteer.geohash || volunteer.availability !== 'AVAILABLE' || lock) return { data: [] };
    const requests = await this.shelters.listOpenRequests({ limit, cursor });
    const { ranked: centres } = await searchNearby(this.repo.db, {
      lat: volunteer.latitude, lng: volunteer.longitude, radiusKm: DEFAULT_RADIUS_KM,
    }, 'centre');
    const offers = await mapNearbyBatches(requests.items, async ({ requestId }) => {
      const request = await this.dispatch.request(requestId);
      if (!isOpenForAllocation(request.status)) return [];
      const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(request.shelterId));
      if (!shelter || shelter.status !== 'ACTIVE') return [];
      const eligible = centres.filter((centre) => haversineDistanceKm(centre, shelter) <= DEFAULT_RADIUS_KM);
      const result: TaskOffer[] = [];
      for (const line of request.items) {
        if (line.outstandingQuantity <= 0) continue;
        for (const centre of eligible) {
          const choices = await this.choices(centre.id, line);
          const options = choices.map((choice) => ({
            bundleId: choice.bundleId,
            quantity: choice.bundleId ? choice.quantity : Math.min(line.outstandingQuantity, choice.supply, volunteer.carryingCapacity),
          })).filter(({ quantity }) => quantity > 0 && quantity <= volunteer.carryingCapacity)
            .sort((a, b) => b.quantity - a.quantity);
          const best = options[0];
          if (best) result.push({
            ...best, centerId: centre.id, centerName: String(centre.row.name), requestId,
            shelterId: shelter.shelterId, shelterName: shelter.name, itemType: line.itemType, urgency: request.urgency,
            pickupStop: deliveryStop({ name: String(centre.row.name), latitude: centre.latitude, longitude: centre.longitude }),
            dropoffStop: deliveryStop(shelter),
          });
        }
      }
      return result;
    });
    return { data: offers.flat(), nextCursor: requests.nextCursor };
  }
}
