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
import { encodeGeohash } from '../../utils/geohash';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import { SheltersRepository } from './shelters.repository';
import type {
  CancelRequestInput,
  CreateRequestInput,
  CreateShelterInput,
  RequestLineItem,
  ShelterProfile,
  ShelterRequestRecord,
  UpdateRequestInput,
} from './shelters.types';

const OPEN_INDEX_STATUSES: readonly RequestStatus[] = ['OPEN', 'PARTIALLY_ALLOCATED'];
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

    return record;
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
    const now = new Date().toISOString();
    const keepInOpenIndex = OPEN_INDEX_STATUSES.includes(existing.status);

    try {
      await this.repo.updateRequest({
        shelterId: existing.shelterId,
        requestId: existing.requestId,
        expectedStatus: existing.status,
        expectedUpdatedAt: existing.updatedAt,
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

    return {
      ...existing,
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

    const now = new Date().toISOString();

    try {
      await this.repo.cancelRequest({
        shelterId: existing.shelterId,
        requestId: existing.requestId,
        expectedStatus: existing.status,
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

    return {
      ...existing,
      status: 'CANCELLED',
      cancelledAt: now,
      cancelledBy: user.userId,
      ...(input.reason !== undefined ? { cancellationReason: input.reason } : {}),
      updatedAt: now,
    };
  }

  async getRequestForAllocation(requestId: string): Promise<ShelterRequestRecord | null> {
    return this.repo.getRequestById(requestId);
  }

  async getShelterForDispatch(shelterId: string): Promise<ShelterProfile | null> {
    return this.repo.getShelterById(shelterId);
  }

  private computeRequestStatus(items: RequestLineItem[]): RequestStatus {
    const allFulfilled = items.every((item) => item.fulfilledQuantity >= item.requestedQuantity);
    if (allFulfilled) {
      return 'FULFILLED';
    }
    const allAllocatedOrFulfilled = items.every(
      (item) => item.allocatedQuantity + item.fulfilledQuantity >= item.requestedQuantity,
    );
    if (allAllocatedOrFulfilled) {
      return 'FULLY_ALLOCATED';
    }
    const anyAllocatedOrFulfilled = items.some(
      (item) => item.allocatedQuantity > 0 || item.fulfilledQuantity > 0,
    );
    if (anyAllocatedOrFulfilled) {
      return 'PARTIALLY_ALLOCATED';
    }
    return 'OPEN';
  }

  prepareRequestAllocationItem(params: {
    request: ShelterRequestRecord;
    itemType: ItemType;
    quantity: number;
    timestamp: string;
  }) {
    const idx = params.request.items.findIndex((i) => i.itemType === params.itemType);
    if (idx < 0) {
      throw ApiError.validationError(
        `Request ${params.request.requestId} does not include item type ${params.itemType}`,
      );
    }

    const line = params.request.items[idx];
    if (line.outstandingQuantity < params.quantity) {
      throw ApiError.conflict(
        `Insufficient outstanding demand for ${params.itemType} on request ${params.request.requestId}`,
        'STATE_CONFLICT',
      );
    }

    const updatedItems = params.request.items.map((item, i) => {
      if (i !== idx) return item;
      const allocatedQuantity = item.allocatedQuantity + params.quantity;
      return {
        ...item,
        allocatedQuantity,
        outstandingQuantity: item.requestedQuantity - (allocatedQuantity + item.fulfilledQuantity),
      };
    });

    const nextStatus = this.computeRequestStatus(updatedItems);
    const keepInOpenIndex = OPEN_INDEX_STATUSES.includes(nextStatus);

    return {
      nextStatus,
      transactItem: this.repo.buildRequestStateUpdateTransactItem({
        shelterId: params.request.shelterId,
        requestId: params.request.requestId,
        expectedStatus: params.request.status,
        expectedUpdatedAt: params.request.updatedAt,
        nextStatus,
        items: updatedItems,
        urgency: params.request.urgency,
        createdAt: params.request.createdAt,
        updatedAt: params.timestamp,
        keepInOpenIndex,
      }),
    };
  }

  prepareRequestReleaseItem(params: {
    request: ShelterRequestRecord;
    itemType: ItemType;
    quantity: number;
    timestamp: string;
  }) {
    const idx = params.request.items.findIndex((i) => i.itemType === params.itemType);
    if (idx < 0) {
      throw ApiError.conflict(
        `Request ${params.request.requestId} does not include item type ${params.itemType}`,
        'STATE_CONFLICT',
      );
    }

    const updatedItems = params.request.items.map((item, i) => {
      if (i !== idx) return item;
      const allocatedQuantity = Math.max(0, item.allocatedQuantity - params.quantity);
      return {
        ...item,
        allocatedQuantity,
        outstandingQuantity: Math.max(
          0,
          item.requestedQuantity - (allocatedQuantity + item.fulfilledQuantity),
        ),
      };
    });

    const nextStatus = this.computeRequestStatus(updatedItems);
    const keepInOpenIndex = OPEN_INDEX_STATUSES.includes(nextStatus);

    return {
      nextStatus,
      transactItem: this.repo.buildRequestStateUpdateTransactItem({
        shelterId: params.request.shelterId,
        requestId: params.request.requestId,
        expectedStatus: params.request.status,
        expectedUpdatedAt: params.request.updatedAt,
        nextStatus,
        items: updatedItems,
        urgency: params.request.urgency,
        createdAt: params.request.createdAt,
        updatedAt: params.timestamp,
        keepInOpenIndex,
      }),
    };
  }

  prepareRequestDeliveryCompletionItem(params: {
    request: ShelterRequestRecord;
    itemType: ItemType;
    pickedUpQuantity: number;
    receivedQuantity: number;
    timestamp: string;
  }) {
    const idx = params.request.items.findIndex((i) => i.itemType === params.itemType);
    if (idx < 0) {
      throw ApiError.conflict(
        `Request ${params.request.requestId} does not include item type ${params.itemType}`,
        'STATE_CONFLICT',
      );
    }

    const updatedItems = params.request.items.map((item, i) => {
      if (i !== idx) return item;
      const allocatedQuantity = Math.max(0, item.allocatedQuantity - params.pickedUpQuantity);
      const fulfilledQuantity = item.fulfilledQuantity + params.receivedQuantity;
      return {
        ...item,
        allocatedQuantity,
        fulfilledQuantity,
        outstandingQuantity: Math.max(
          0,
          item.requestedQuantity - (allocatedQuantity + fulfilledQuantity),
        ),
      };
    });

    const nextStatus = this.computeRequestStatus(updatedItems);
    const keepInOpenIndex = OPEN_INDEX_STATUSES.includes(nextStatus);

    return {
      nextStatus,
      transactItem: this.repo.buildRequestStateUpdateTransactItem({
        shelterId: params.request.shelterId,
        requestId: params.request.requestId,
        expectedStatus: params.request.status,
        expectedUpdatedAt: params.request.updatedAt,
        nextStatus,
        items: updatedItems,
        urgency: params.request.urgency,
        createdAt: params.request.createdAt,
        updatedAt: params.timestamp,
        keepInOpenIndex,
      }),
    };
  }
}
