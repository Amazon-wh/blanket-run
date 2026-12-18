import { ApiClientError } from './apiClient';
import type {
  AdjustStockPayload,
  Bundle,
  CentreProfile,
  CreateBundlePayload,
  CreateDonationPayload,
  CreateRequestPayload,
  Donation,
  InventoryAggregate,
  ItemType,
  ShelterRequest,
  UpdateRequestPayload,
  UploadUrlRequest,
  UploadUrlResponse,
  VerifyDonationPayload,
} from '../types/domain';

const STORAGE_KEY = 'blanket_run_phase1_mock_state_v1';

interface MockState {
  donations: Donation[];
  centres: CentreProfile[];
  bundles: Bundle[];
  requests: ShelterRequest[];
}

function createInitialState(): MockState {
  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 45 * 60 * 1000).toISOString();

  return {
    centres: [
      {
        centerId: 'C101',
        name: 'Patna Junction Relief Hub',
        address: 'Station Road, Patna',
        location: { latitude: 25.6039, longitude: 85.1372 },
        geohash: 'tus9',
        inventory: {
          BLANKET: {
            itemType: 'BLANKET',
            totalReceived: 100,
            available: 60,
            reserved: 20,
            pickedUp: 10,
            delivered: 10,
            updatedAt: earlier,
          },
          JACKET: {
            itemType: 'JACKET',
            totalReceived: 45,
            available: 30,
            reserved: 5,
            pickedUp: 5,
            delivered: 5,
            updatedAt: earlier,
          },
        },
      },
      {
        centerId: 'C102',
        name: 'Rajendra Nagar Collection Point',
        address: 'Kankarbagh Main Rd, Patna',
        location: { latitude: 25.5985, longitude: 85.1618 },
        geohash: 'tus9',
        inventory: {
          BLANKET: {
            itemType: 'BLANKET',
            totalReceived: 40,
            available: 35,
            reserved: 0,
            pickedUp: 0,
            delivered: 5,
            updatedAt: earlier,
          },
          JACKET: {
            itemType: 'JACKET',
            totalReceived: 20,
            available: 20,
            reserved: 0,
            pickedUp: 0,
            delivered: 0,
            updatedAt: earlier,
          },
        },
      },
    ],
    donations: [
      {
        donationId: 'D101',
        donorId: 'U-DONOR-1',
        donorName: 'Meera Singh',
        centerId: 'C101',
        items: [
          { itemType: 'BLANKET', quantity: 25, condition: 'GOOD' },
          { itemType: 'JACKET', quantity: 10, condition: 'NEW' },
        ],
        fulfilmentMethod: 'DROPOFF',
        photoKeys: ['donations/U-DONOR-1/sample-pack.jpg'],
        notes: 'Wrapped in waterproof bags',
        status: 'DROPPED_OFF',
        events: [
          {
            eventId: 'EV-1',
            status: 'CREATED',
            timestamp: earlier,
            actorId: 'U-DONOR-1',
            notes: 'Donation registered by donor',
          },
          {
            eventId: 'EV-2',
            status: 'DROPPED_OFF',
            timestamp: now,
            actorId: 'U-DONOR-1',
            notes: 'Dropped off at Patna Junction Relief Hub',
          },
        ],
        createdAt: earlier,
        updatedAt: now,
      },
      {
        donationId: 'D100',
        donorId: 'U-DONOR-1',
        donorName: 'Meera Singh',
        centerId: 'C101',
        items: [{ itemType: 'BLANKET', quantity: 30, condition: 'NEW' }],
        verifiedItems: [{ itemType: 'BLANKET', quantity: 30, condition: 'NEW' }],
        fulfilmentMethod: 'PICKUP',
        pickupLocation: { latitude: 25.5941, longitude: 85.1376 },
        notes: 'Packed in 3 labelled cartons',
        status: 'ADDED_TO_INVENTORY',
        events: [
          {
            eventId: 'EV-01',
            status: 'CREATED',
            timestamp: earlier,
            actorId: 'U-DONOR-1',
          },
          {
            eventId: 'EV-02',
            status: 'VERIFIED',
            timestamp: earlier,
            actorId: 'U-CENTRE-1',
            notes: 'Verified 30 new fleece blankets',
          },
          {
            eventId: 'EV-03',
            status: 'ADDED_TO_INVENTORY',
            timestamp: earlier,
            actorId: 'U-CENTRE-1',
          },
        ],
        createdAt: earlier,
        updatedAt: earlier,
      },
    ],
    bundles: [
      {
        bundleId: 'B101',
        centerId: 'C101',
        donationId: 'D100',
        itemType: 'BLANKET',
        quantity: 15,
        status: 'AVAILABLE',
        qrTokenId: 'br-qr-9f81c4a2e7b0',
        createdAt: earlier,
        updatedAt: earlier,
      },
      {
        bundleId: 'B102',
        centerId: 'C101',
        itemType: 'JACKET',
        quantity: 10,
        status: 'RESERVED',
        qrTokenId: 'br-qr-3d44a91bc102',
        createdAt: earlier,
        updatedAt: now,
      },
    ],
    requests: [
      {
        requestId: 'R501',
        shelterId: 'S101',
        shelterName: 'Gandhi Maidan Shelter',
        itemType: 'BLANKET',
        quantity: 50,
        allocatedQuantity: 20,
        deliveredQuantity: 0,
        urgency: 'CRITICAL',
        status: 'PARTIALLY_ALLOCATED',
        notes: 'Cold wave intake spike; 50 adults tonight',
        createdAt: earlier,
        updatedAt: now,
      },
      {
        requestId: 'R502',
        shelterId: 'S101',
        shelterName: 'Gandhi Maidan Shelter',
        itemType: 'JACKET',
        quantity: 20,
        allocatedQuantity: 0,
        deliveredQuantity: 0,
        urgency: 'HIGH',
        status: 'OPEN',
        notes: 'Adult medium & large winter jackets needed',
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

let inMemoryFallback: MockState | null = null;

function readState(): MockState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as MockState;
    }
  } catch {
    // Ignore storage unavailability
  }
  if (!inMemoryFallback) {
    inMemoryFallback = createInitialState();
  }
  return inMemoryFallback;
}

function writeState(state: MockState): void {
  inMemoryFallback = state;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage unavailability
  }
}

function randomId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

export const mockStore = {
  reset(): void {
    const fresh = createInitialState();
    writeState(fresh);
  },

  createUploadUrl(payload: UploadUrlRequest): UploadUrlResponse {
    if (payload.fileSizeBytes <= 0 || payload.fileSizeBytes > 10 * 1024 * 1024) {
      throw new ApiClientError(
        'Image must be between 1 byte and 10 MB.',
        400,
        'VALIDATION_ERROR',
      );
    }
    const ext = payload.contentType.split('/')[1] || 'jpg';
    const objectKey = `donations/demo/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    return {
      uploadUrl: `mock-s3://blanket-run-uploads/${objectKey}`,
      objectKey,
      expiresInSeconds: 300,
    };
  },

  createDonation(
    donorId: string,
    donorName: string,
    payload: CreateDonationPayload,
  ): Donation {
    const state = readState();
    const now = new Date().toISOString();
    const donationId = randomId('D');
    const donation: Donation = {
      donationId,
      donorId,
      donorName,
      centerId: 'C101',
      items: payload.items,
      fulfilmentMethod: payload.fulfilmentMethod,
      pickupLocation: payload.pickupLocation,
      photoKeys: payload.photoKeys,
      notes: payload.notes,
      status:
        payload.fulfilmentMethod === 'DROPOFF' ? 'DROPPED_OFF' : 'CREATED',
      events: [
        {
          eventId: randomId('EV'),
          status:
            payload.fulfilmentMethod === 'DROPOFF' ? 'DROPPED_OFF' : 'CREATED',
          timestamp: now,
          actorId: donorId,
          notes:
            payload.fulfilmentMethod === 'DROPOFF'
              ? 'Submitted for centre drop-off verification'
              : 'Submitted with pickup location',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    state.donations.unshift(donation);
    writeState(state);
    return donation;
  },

  listDonations(donorId?: string): Donation[] {
    const state = readState();
    if (!donorId) return state.donations;
    return state.donations.filter((d) => d.donorId === donorId);
  },

  getDonation(donationId: string): Donation {
    const state = readState();
    const found = state.donations.find((d) => d.donationId === donationId);
    if (!found) {
      throw new ApiClientError('Donation not found.', 404, 'NOT_FOUND');
    }
    return found;
  },

  verifyDonation(
    donationId: string,
    operatorId: string,
    payload: VerifyDonationPayload,
  ): Donation {
    const state = readState();
    const donation = state.donations.find((d) => d.donationId === donationId);
    if (!donation) {
      throw new ApiClientError('Donation not found.', 404, 'NOT_FOUND');
    }
    if (
      donation.status === 'ADDED_TO_INVENTORY' ||
      donation.status === 'REJECTED'
    ) {
      throw new ApiClientError(
        `Donation ${donationId} is already ${donation.status}.`,
        409,
        'STATE_CONFLICT',
      );
    }

    const now = new Date().toISOString();
    donation.centerId = payload.centerId;
    donation.updatedAt = now;
    donation.events = donation.events || [];

    if (payload.decision === 'REJECT') {
      donation.status = 'REJECTED';
      donation.events.push({
        eventId: randomId('EV'),
        status: 'REJECTED',
        timestamp: now,
        actorId: operatorId,
        notes: payload.notes || 'Rejected during centre inspection',
      });
      writeState(state);
      return donation;
    }

    const centre = state.centres.find((c) => c.centerId === payload.centerId);
    if (!centre) {
      throw new ApiClientError('Collection centre not found.', 404, 'NOT_FOUND');
    }
    centre.inventory = centre.inventory || {};

    for (const item of payload.verifiedItems) {
      const existing = centre.inventory[item.itemType] ?? {
        itemType: item.itemType,
        totalReceived: 0,
        available: 0,
        reserved: 0,
        pickedUp: 0,
        delivered: 0,
        updatedAt: now,
      };
      existing.totalReceived += item.quantity;
      existing.available += item.quantity;
      existing.updatedAt = now;
      centre.inventory[item.itemType] = existing;
    }

    donation.verifiedItems = payload.verifiedItems;
    donation.status = 'ADDED_TO_INVENTORY';
    donation.events.push(
      {
        eventId: randomId('EV'),
        status: 'VERIFIED',
        timestamp: now,
        actorId: operatorId,
        notes: payload.notes || 'Verified by centre operator',
      },
      {
        eventId: randomId('EV'),
        status: 'ADDED_TO_INVENTORY',
        timestamp: now,
        actorId: operatorId,
        notes: `Added to ${centre.name} available stock`,
      },
    );

    writeState(state);
    return donation;
  },

  listCentres(): CentreProfile[] {
    return readState().centres;
  },

  getCentreInventory(centerId: string): InventoryAggregate[] {
    const centre = readState().centres.find((c) => c.centerId === centerId);
    if (!centre) {
      throw new ApiClientError('Centre not found.', 404, 'NOT_FOUND');
    }
    return Object.values(centre.inventory ?? {}) as InventoryAggregate[];
  },

  adjustCentreStock(
    centerId: string,
    payload: AdjustStockPayload,
  ): InventoryAggregate {
    const state = readState();
    const centre = state.centres.find((c) => c.centerId === centerId);
    if (!centre) {
      throw new ApiClientError('Centre not found.', 404, 'NOT_FOUND');
    }
    centre.inventory = centre.inventory || {};
    const now = new Date().toISOString();
    const current: InventoryAggregate = centre.inventory[payload.itemType] ?? {
      itemType: payload.itemType,
      totalReceived: 0,
      available: 0,
      reserved: 0,
      pickedUp: 0,
      delivered: 0,
      updatedAt: now,
    };

    if (current.available + payload.delta < 0) {
      throw new ApiClientError(
        'Available inventory cannot drop below zero.',
        409,
        'INSUFFICIENT_INVENTORY',
      );
    }

    current.available += payload.delta;
    current.totalReceived += payload.delta;
    current.updatedAt = now;
    centre.inventory[payload.itemType] = current;
    writeState(state);
    return current;
  },

  listCentreBundles(centerId: string): Bundle[] {
    return readState().bundles.filter((b) => b.centerId === centerId);
  },

  createBundle(payload: CreateBundlePayload): Bundle {
    const state = readState();
    const centre = state.centres.find((c) => c.centerId === payload.centerId);
    if (!centre) {
      throw new ApiClientError('Centre not found.', 404, 'NOT_FOUND');
    }
    const stock = centre.inventory?.[payload.itemType as ItemType];
    if (!stock || stock.available < payload.quantity) {
      throw new ApiClientError(
        `Only ${stock?.available ?? 0} ${payload.itemType.toLowerCase()}s available to bundle.`,
        409,
        'INSUFFICIENT_INVENTORY',
      );
    }

    const now = new Date().toISOString();
    const bundle: Bundle = {
      bundleId: randomId('B'),
      centerId: payload.centerId,
      donationId: payload.donationId,
      itemType: payload.itemType,
      quantity: payload.quantity,
      status: 'AVAILABLE',
      qrTokenId: `br-qr-${Math.random().toString(36).slice(2, 12)}`,
      createdAt: now,
      updatedAt: now,
    };
    state.bundles.unshift(bundle);
    writeState(state);
    return bundle;
  },

  createRequest(
    shelterId: string,
    payload: CreateRequestPayload,
  ): ShelterRequest {
    const state = readState();
    const now = new Date().toISOString();
    const req: ShelterRequest = {
      requestId: randomId('R'),
      shelterId,
      shelterName:
        shelterId === 'S101' ? 'Gandhi Maidan Shelter' : `Shelter ${shelterId}`,
      itemType: payload.itemType,
      quantity: payload.quantity,
      allocatedQuantity: 0,
      deliveredQuantity: 0,
      urgency: payload.urgency,
      status: 'OPEN',
      notes: payload.notes,
      createdAt: now,
      updatedAt: now,
    };
    state.requests.unshift(req);
    writeState(state);
    return req;
  },

  listRequests(): ShelterRequest[] {
    return readState().requests;
  },

  getRequest(requestId: string): ShelterRequest {
    const found = readState().requests.find((r) => r.requestId === requestId);
    if (!found) {
      throw new ApiClientError('Request not found.', 404, 'NOT_FOUND');
    }
    return found;
  },

  updateRequest(
    requestId: string,
    payload: UpdateRequestPayload,
  ): ShelterRequest {
    const state = readState();
    const req = state.requests.find((r) => r.requestId === requestId);
    if (!req) {
      throw new ApiClientError('Request not found.', 404, 'NOT_FOUND');
    }
    if (req.status === 'CANCELLED' || req.status === 'FULFILLED') {
      throw new ApiClientError(
        `Cannot modify request in ${req.status} state.`,
        422,
        'INVALID_TRANSITION',
      );
    }

    if (payload.quantity !== undefined) {
      if (payload.quantity < req.deliveredQuantity) {
        throw new ApiClientError(
          `Quantity cannot be below already delivered amount (${req.deliveredQuantity}).`,
          422,
          'INVALID_TRANSITION',
        );
      }
      req.quantity = payload.quantity;
      if (req.allocatedQuantity > req.quantity) {
        req.allocatedQuantity = req.quantity;
      }
    }
    if (payload.urgency !== undefined) req.urgency = payload.urgency;
    if (payload.notes !== undefined) req.notes = payload.notes;
    req.updatedAt = new Date().toISOString();
    writeState(state);
    return req;
  },

  cancelRequest(requestId: string): ShelterRequest {
    const state = readState();
    const req = state.requests.find((r) => r.requestId === requestId);
    if (!req) {
      throw new ApiClientError('Request not found.', 404, 'NOT_FOUND');
    }
    req.status = 'CANCELLED';
    req.updatedAt = new Date().toISOString();
    writeState(state);
    return req;
  },
};
