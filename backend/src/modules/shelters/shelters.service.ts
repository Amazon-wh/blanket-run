import { randomUUID } from 'node:crypto';
import { isConditionalCheckFailure } from '../../config/dynamodb';
import {
  REQUEST_URGENCIES,
  type AuthenticatedUser,
  type ItemType,
  type RequestStatus,
  type RequestUrgency,
} from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { nextTimestamp } from '../../utils/timestamps';
import { encodeGeohash } from '../../utils/geohash';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import { isOpenForAllocation, statusFromRequestTotals } from './request-status';
import { SheltersRepository } from './shelters.repository';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';
import type {
  CancelRequestInput,
  CreateRequestInput,
  CreateShelterInput,
  RequestLineItem,
  ShelterProfile,
  ShelterRequestRecord,
  UpdateRequestInput,
} from './shelters.types';

const NON_EDITABLE_STATUSES: readonly RequestStatus[] = ['CANCELLED', 'FULFILLED'];

interface OpenRequestsCursor {
  bandIndex: number;
  lastKey?: Record<string, unknown>;
}

export class SheltersService {
  private readonly repo: SheltersRepository;

  constructor(repo = new SheltersRepository()) {
    this.repo = repo;
  }

  private assertShelterAccess(user: AuthenticatedUser, shelter: ShelterProfile): void {
    if (user.role === 'ADMIN') {
      return;
    }
    if (user.role === 'SHELTER_OPERATOR' && shelter.operatorUserId === user.userId) {
      return;
    }
    throw ApiError.forbidden('You do not have permission to access or manage this shelter');
  }

  async registerShelter(
    user: AuthenticatedUser,
    input: CreateShelterInput,
  ): Promise<ShelterProfile> {
    if (user.role !== 'ADMIN' && user.role !== 'SHELTER_OPERATOR') {
      throw ApiError.forbidden('Only administrators or shelter operators can register shelters');
    }

    if (
      user.role === 'SHELTER_OPERATOR' &&
      input.operatorUserId &&
      input.operatorUserId !== user.userId
    ) {
      throw ApiError.forbidden('Shelter operators cannot register shelters for another user');
    }

    const operatorUserId =
      user.role === 'ADMIN' && input.operatorUserId ? input.operatorUserId : user.userId;

    const now = new Date().toISOString();
    const shelterId = randomUUID();
    const geohash = encodeGeohash(input.latitude, input.longitude, 5);

    const profile: ShelterProfile = {
      shelterId,
      operatorUserId,
      name: input.name,
      location: input.location,
      latitude: input.latitude,
      longitude: input.longitude,
      geohash,
      ...(input.contact ? { contact: input.contact } : {}),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.repo.createShelter(profile);
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict('Shelter already exists', 'CONFLICT');
      }
      throw error;
    }

    await emitRealtime('shelter.updated', resourceRooms({ shelterId: profile.shelterId }), {
      shelterId: profile.shelterId, status: profile.status,
    });

    return profile;
  }

  async getShelterById(user: AuthenticatedUser, shelterId: string): Promise<ShelterProfile> {
    const shelter = await this.repo.getShelterById(shelterId);
    if (!shelter) {
      throw ApiError.notFound('Shelter not found');
    }

    this.assertShelterAccess(user, shelter);
    return shelter;
  }

  async createRequest(
    user: AuthenticatedUser,
    shelterId: string,
    input: CreateRequestInput,
  ): Promise<ShelterRequestRecord> {
    if (user.role !== 'SHELTER_OPERATOR') {
      throw ApiError.forbidden('Only the owning shelter operator can create shelter requests');
    }

    const shelter = await this.repo.getShelterById(shelterId);
    if (!shelter) {
      throw ApiError.notFound('Shelter not found');
    }

    if (shelter.operatorUserId !== user.userId) {
      throw ApiError.forbidden('You can only create requests for your own shelter');
    }

    const now = new Date().toISOString();
    const requestId = randomUUID();

    const items: RequestLineItem[] = input.items.map((item) => ({
      itemType: item.itemType,
      requestedQuantity: item.quantity,
      allocatedQuantity: 0,
      fulfilledQuantity: 0,
      outstandingQuantity: item.quantity,
    }));

    const record: ShelterRequestRecord = {
      requestId,
      shelterId,
      createdBy: user.userId,
      items,
      itemTypes: items.map((i) => i.itemType),
      urgency: input.urgency,
      status: 'OPEN',
      ...(input.notes ? { notes: input.notes } : {}),
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.repo.createRequest(record);
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict('Request identifier conflict', 'CONFLICT');
      }
      throw error;
    }

    await emitRealtime('request.created', resourceRooms({ shelterId }), {
      requestId, shelterId, status: record.status,
    });

    return record;
  }

  async getRequest(user: AuthenticatedUser, requestId: string) {
    const request = await this.repo.getRequestById(requestId);
    if (!request) throw ApiError.notFound('Shelter request not found');
    await this.getShelterById(user, request.shelterId);
    return request;
  }

  async listShelterRequests(user: AuthenticatedUser, shelterId: string, limit: number, cursor?: string) {
    await this.getShelterById(user, shelterId);
    const key = decodeCursor<Record<string, unknown>>(cursor);
    if (key && (key.PK !== `SHELTER#${shelterId}` || typeof key.SK !== 'string' || !key.SK.startsWith('REQUEST#'))) {
      throw ApiError.badRequest('Invalid shelter request cursor');
    }
    const page = await this.repo.listShelterRequests(shelterId, limit, key);
    return { data: page.items, nextCursor: encodeCursor(page.lastEvaluatedKey) };
  }

  async listOpenRequests(params: {
    limit: number;
    cursor?: string;
    urgency?: RequestUrgency;
    itemType?: ItemType;
  }): Promise<{ items: ShelterRequestRecord[]; nextCursor?: string }> {
    const bands: readonly RequestUrgency[] = params.urgency
      ? [params.urgency]
      : REQUEST_URGENCIES;

    const decoded = decodeCursor<OpenRequestsCursor>(params.cursor);
    let bandIndex = decoded?.bandIndex ?? 0;
    let lastKey = decoded?.lastKey;

    if (bandIndex < 0 || bandIndex >= bands.length) {
      throw ApiError.badRequest('Invalid pagination cursor');
    }

    const collected: ShelterRequestRecord[] = [];
    let nextCursorPayload: OpenRequestsCursor | undefined;

    while (bandIndex < bands.length && collected.length < params.limit) {
      const remaining = params.limit - collected.length;
      const result = await this.repo.queryOpenRequestsByUrgency({
        urgency: bands[bandIndex],
        itemType: params.itemType,
        limit: remaining,
        exclusiveStartKey: lastKey,
      });

      collected.push(...result.items);

      if (result.lastEvaluatedKey) {
        if (collected.length >= params.limit) {
          nextCursorPayload = {
            bandIndex,
            lastKey: result.lastEvaluatedKey,
          };
          break;
        }
        lastKey = result.lastEvaluatedKey;
      } else {
        bandIndex += 1;
        lastKey = undefined;
        if (collected.length >= params.limit && bandIndex < bands.length) {
          nextCursorPayload = { bandIndex };
          break;
        }
      }
    }

    return {
      items: collected,
      nextCursor: encodeCursor(
        nextCursorPayload as unknown as Record<string, unknown> | undefined,
      ),
    };
  }

  async updateRequest(
    user: AuthenticatedUser,
    requestId: string,
    input: UpdateRequestInput,
  ): Promise<ShelterRequestRecord> {
    const existing = await this.repo.getRequestById(requestId);
    if (!existing) {
      throw ApiError.notFound('Shelter request not found');
    }

    const shelter = await this.repo.getShelterById(existing.shelterId);
    if (!shelter) {
      throw ApiError.notFound('Shelter not found');
    }

    this.assertShelterAccess(user, shelter);

    if (NON_EDITABLE_STATUSES.includes(existing.status)) {
      throw ApiError.conflict(
        `Cannot update request in status ${existing.status}`,
        'STATE_CONFLICT',
      );
    }

    let nextItems = existing.items;
    if (input.items) {
      const existingByType = new Map(existing.items.map((item) => [item.itemType, item]));
      const inputTypes = new Set(input.items.map((i) => i.itemType));

      for (const oldItem of existing.items) {
        const committed = oldItem.allocatedQuantity + oldItem.fulfilledQuantity;
        if (!inputTypes.has(oldItem.itemType) && committed > 0) {
          throw ApiError.conflict(
            `Cannot remove ${oldItem.itemType} because ${committed} units are already allocated or fulfilled`,
            'STATE_CONFLICT',
          );
        }
      }

      nextItems = input.items.map((item) => {
        const prev = existingByType.get(item.itemType);
        const allocated = prev?.allocatedQuantity ?? 0;
        const fulfilled = prev?.fulfilledQuantity ?? 0;
        const committed = allocated + fulfilled;
        if (item.quantity < committed) {
          throw ApiError.conflict(
            `Requested quantity for ${item.itemType} (${item.quantity}) cannot be less than allocated + fulfilled (${committed})`,
            'STATE_CONFLICT',
          );
        }
        return {
          itemType: item.itemType,
          requestedQuantity: item.quantity,
          allocatedQuantity: allocated,
          fulfilledQuantity: fulfilled,
          outstandingQuantity: item.quantity - committed,
        };
      });
    }

    const nextUrgency = input.urgency ?? existing.urgency;
    const nextNotes = input.notes !== undefined ? input.notes : existing.notes;
    const nextItemTypes = nextItems.map((i) => i.itemType);
    const now = nextTimestamp(existing.updatedAt, new Date().toISOString());
    const status = input.items ? statusFromRequestTotals(nextItems, existing.status) : existing.status;
    const keepInOpenIndex = isOpenForAllocation(status);

    try {
      await this.repo.updateRequest({
        shelterId: existing.shelterId,
        requestId: existing.requestId,
        expectedStatus: existing.status,
        expectedUpdatedAt: existing.updatedAt,
        status,
        items: nextItems,
        itemTypes: nextItemTypes,
        urgency: nextUrgency,
        notes: nextNotes,
        createdAt: existing.createdAt,
        updatedAt: now,
        keepInOpenIndex,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Request was modified concurrently; please retry',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    await emitRealtime('request.updated', resourceRooms({ shelterId: existing.shelterId }), {
      requestId, shelterId: existing.shelterId, status,
    });

    return {
      ...existing,
      status,
      items: nextItems,
      itemTypes: nextItemTypes,
      urgency: nextUrgency,
      ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
      updatedAt: now,
    };
  }

  async cancelRequest(
    user: AuthenticatedUser,
    requestId: string,
    input: CancelRequestInput,
  ): Promise<ShelterRequestRecord> {
    const existing = await this.repo.getRequestById(requestId);
    if (!existing) {
      throw ApiError.notFound('Shelter request not found');
    }

    const shelter = await this.repo.getShelterById(existing.shelterId);
    if (!shelter) {
      throw ApiError.notFound('Shelter not found');
    }

    this.assertShelterAccess(user, shelter);

    if (NON_EDITABLE_STATUSES.includes(existing.status)) {
      throw ApiError.conflict(
        `Request in status ${existing.status} cannot be cancelled`,
        'STATE_CONFLICT',
      );
    }

    if (existing.items.some((item) => item.allocatedQuantity > 0)) {
      throw ApiError.conflict('Release outstanding allocations before cancelling this request', 'STATE_CONFLICT');
    }
    const now = nextTimestamp(existing.updatedAt, new Date().toISOString());

    try {
      await this.repo.cancelRequest({
        shelterId: existing.shelterId,
        requestId: existing.requestId,
        expectedStatus: existing.status,
        expectedUpdatedAt: existing.updatedAt,
        cancelledBy: user.userId,
        cancelledAt: now,
        reason: input.reason,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Request was already cancelled or modified concurrently',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    await emitRealtime('request.updated', resourceRooms({ shelterId: existing.shelterId }), {
      requestId, shelterId: existing.shelterId, status: 'CANCELLED',
    });

    return {
      ...existing,
      status: 'CANCELLED',
      cancelledAt: now,
      cancelledBy: user.userId,
      ...(input.reason !== undefined ? { cancellationReason: input.reason } : {}),
      updatedAt: now,
    };
  }
}
