import { KeyBuilder } from '../../config/dynamodb';
import { ApiError } from '../../utils/ApiError';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import type { DispatchService } from '../dispatch/dispatch.service';
import type { Delivery } from '../dispatch/dispatch.types';
import { InventoryRepository } from '../inventory/inventory.repository';
import type { CentreProfile } from '../inventory/inventory.types';
import type { ShelterProfile, ShelterRequestRecord } from '../shelters/shelters.types';
import type { SheltersService } from '../shelters/shelters.service';
import type { VolunteerProfile } from '../volunteers/volunteers.types';

export const mapLayers = ['centres', 'shelters', 'volunteers', 'requests', 'activeDeliveries'] as const;
type Layer = (typeof mapLayers)[number];

function point(profile: { latitude: number; longitude: number }) {
  return { latitude: profile.latitude, longitude: profile.longitude };
}

export class AdminMapService {
  private readonly inventory: InventoryRepository;

  constructor(private readonly dispatch: DispatchService, private readonly shelters: SheltersService) {
    this.inventory = new InventoryRepository(dispatch.repo.db);
  }

  async page(layer: Layer, limit: number, cursor?: string) {
    const { repo } = this.dispatch;
    if (layer === 'requests') {
      const page = await this.shelters.listOpenRequests({ limit, cursor });
      return { data: page.items.map(publicRequest), nextCursor: page.nextCursor };
    }
    const index = layer === 'volunteers' ? 'GSI3' : 'GSI1';
    const partition = {
      centres: 'CENTER#ACTIVE', shelters: 'SHELTER#ACTIVE', volunteers: 'VOLUNTEER#AVAILABLE', activeDeliveries: 'DELIVERY#ACTIVE',
    }[layer];
    const key = decodeCursor<Record<string, unknown>>(cursor);
    if (key && (key[`${index}PK`] !== partition || typeof key[`${index}SK`] !== 'string' ||
      typeof key.PK !== 'string' || typeof key.SK !== 'string')) throw ApiError.badRequest('Invalid map cursor.');
    const page = await repo.db.queryItems<Record<string, unknown>>({
      IndexName: index, KeyConditionExpression: `${index}PK = :pk`, ExpressionAttributeValues: { ':pk': partition },
      Limit: limit, ExclusiveStartKey: key,
    });
    const nextCursor = encodeCursor(page.lastEvaluatedKey);
    switch (layer) {
      case 'centres':
        return { data: await Promise.all(page.items.map(async (item) => {
          const centre = item as unknown as CentreProfile;
          return { centerId: centre.centerId, name: centre.name, location: point(centre),
            inventory: await this.inventory.getCentreInventory(centre.centerId) };
        })), nextCursor };
      case 'shelters':
        return { data: page.items.map((item) => {
          const shelter = item as unknown as ShelterProfile;
          return { shelterId: shelter.shelterId, name: shelter.name, location: point(shelter) };
        }), nextCursor };
      case 'volunteers':
        return { data: (await Promise.all(page.items.map(async (item) => {
          const volunteer = item as unknown as VolunteerProfile;
          if (await repo.get({ PK: KeyBuilder.volunteer(volunteer.volunteerId).PK, SK: 'ACTIVE_DELIVERY' })) return null;
          return { volunteerId: volunteer.volunteerId, vehicleType: volunteer.vehicleType,
            carryingCapacity: volunteer.carryingCapacity, location: point(volunteer) };
        }))).filter((item) => item !== null), nextCursor };
      case 'activeDeliveries':
        return { data: await Promise.all(page.items.map(async (item) => {
          const delivery = item as unknown as Delivery;
          const [centre, shelter, volunteer, shelterRequest] = await Promise.all([
            repo.get<CentreProfile>(KeyBuilder.centre(delivery.centerId)),
            repo.get<ShelterProfile>(KeyBuilder.shelter(delivery.shelterId)),
            repo.get<VolunteerProfile>(KeyBuilder.volunteer(delivery.volunteerId)),
            this.dispatch.request(delivery.requestId),
          ]);
          return {
            deliveryId: delivery.deliveryId, requestId: delivery.requestId, centerId: delivery.centerId,
            shelterId: delivery.shelterId, volunteerId: delivery.volunteerId, status: delivery.status,
            urgency: shelterRequest.urgency, itemType: delivery.itemType, quantity: delivery.quantity, remainingQuantity: delivery.remainingQuantity,
            deliveredQuantity: delivery.deliveredQuantity, hasPendingReceipt: Boolean(delivery.pendingReceipt),
            reallocationRequired: Boolean(delivery.reallocationRequired), expiresAt: delivery.expiresAt, updatedAt: delivery.updatedAt, pickedUpAt: delivery.pickedUpAt,
            route: [
              volunteer?.geohash ? point(volunteer) : null,
              delivery.status !== 'IN_TRANSIT' && centre ? point(centre) : null,
              shelter ? point(shelter) : null,
            ].filter((item) => item !== null),
          };
        })), nextCursor };
    }
  }

  async audit(requestId: string, limit: number, cursor?: string) {
    const pk = KeyBuilder.requestLookup(requestId).PK;
    const key = decodeCursor<Record<string, unknown>>(cursor);
    if (key && (key.PK !== pk || typeof key.SK !== 'string' || !key.SK.startsWith('AUDIT#'))) throw ApiError.badRequest('Invalid audit cursor.');
    const page = await this.dispatch.repo.db.queryItems<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': pk, ':prefix': 'AUDIT#' },
      ScanIndexForward: false, ConsistentRead: true, Limit: limit, ExclusiveStartKey: key,
    });
    return { data: page.items.map(({ PK, SK, entityType, ...event }) => ({ eventId: SK, ...event })), nextCursor: encodeCursor(page.lastEvaluatedKey) };
  }
}

function publicRequest({ requestId, shelterId, items, status, urgency, createdAt, emergencyReason }: ShelterRequestRecord) {
  return { requestId, shelterId, items, status, urgency, createdAt, emergencyReason };
}
