import type { Assignment, AuditEvent, Destination, MapSnapshot, Recommendation, RoutePreview } from './adminService';
import type { GeoPoint } from '../types/domain';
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
  Delivery,
  ReceiptInput,
  Reservation,
  ReservationStatus,
  TaskOffer,
  VolunteerProfile,
} from '../types/domain';

function generateDemoQrTokenId() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `brq_${btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_')}`;
}

const STORAGE_KEY = 'blanket_run_phase1_mock_state_v1';

interface MockState {
  donations: Donation[];
  centres: CentreProfile[];
  bundles: Bundle[];
  requests: ShelterRequest[];
  deliveries?: Delivery[];
  audit?: Record<string, AuditEvent[]>;
  volunteer?: VolunteerProfile;
  claimReplays?: Record<string, { fingerprint: string; result: Reservation }>;
  receiptReplays?: Record<string, { fingerprint: string; result: Delivery }>;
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
        allocatedQuantity: 0,
        deliveredQuantity: 0,
        urgency: 'CRITICAL',
        status: 'OPEN',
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
      {
        requestId: 'R503', shelterId: 'S102', shelterName: 'Rajendra Nagar Shelter', itemType: 'BLANKET',
        quantity: 40, allocatedQuantity: 0, deliveredQuantity: 0, urgency: 'MEDIUM', status: 'OPEN',
        createdAt: earlier, updatedAt: now,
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

function availableLoose(state: MockState, centerId: string, itemType: ItemType): number {
  const stock = state.centres.find((centre) => centre.centerId === centerId)?.inventory?.[itemType];
  const packed = state.bundles.filter((bundle) => bundle.centerId === centerId &&
    bundle.itemType === itemType && bundle.status === 'AVAILABLE').reduce((sum, bundle) => sum + bundle.quantity, 0);
  return (stock?.available ?? 0) - packed;
}

function demoVolunteer(state: MockState): VolunteerProfile {
  return state.volunteer ?? {
    volunteerId: 'U-VOL-1', name: 'Ravi Kumar', status: 'AVAILABLE', vehicleType: 'CAR', capacityUnits: 40,
    location: { latitude: 25.5941, longitude: 85.1376 },
  };
}

function updateRequestTotals(request: ShelterRequest, allocated: number, delivered: number, now: string) {
  request.allocatedQuantity += allocated;
  request.deliveredQuantity += delivered;
  if (request.status !== 'CANCELLED') {
    const committed = request.allocatedQuantity + request.deliveredQuantity;
    request.status = request.allocatedQuantity === 0 && request.deliveredQuantity >= request.quantity ? 'FULFILLED'
      : committed >= request.quantity ? 'FULLY_ALLOCATED' : committed > 0 ? 'PARTIALLY_ALLOCATED' : 'OPEN';
  }
  request.updatedAt = now;
}

function taskParts(state: MockState, task: Delivery) {
  const request = state.requests.find((request) => request.requestId === task.requestId);
  const stock = state.centres.find((centre) => centre.centerId === task.centerId)?.inventory?.[task.itemType];
  const bundle = state.bundles.find((bundle) => bundle.bundleId === task.bundleId);
  if (!request || !stock || !bundle) throw new ApiClientError('Delivery records are unavailable.', 409, 'STATE_CONFLICT');
  return { request, stock, bundle };
}

function unpicked(task: Delivery) {
  return task.status === 'ASSIGNED' || task.status === 'PICKUP_PENDING';
}

function moveUnpicked(state: MockState, task: Delivery, status: 'CANCELLED' | 'EXPIRED', now: string) {
  const { request, stock, bundle } = taskParts(state, task);
  stock.reserved -= task.quantity;
  stock.available += task.quantity;
  stock.updatedAt = now;
  bundle.status = 'AVAILABLE';
  bundle.updatedAt = now;
  task.status = status;
  task.remainingQuantity = 0;
  task.updatedAt = now;
  updateRequestTotals(request, -task.quantity, 0, now);
}

function writeAudit(state: MockState, requestId: string, action: string, reason: string, quantity?: number) {
  const records = (state.audit ??= {});
  (records[requestId] ??= []).unshift({
    eventId: crypto.randomUUID(), action, reason, actorId: 'Demo operations', createdAt: new Date().toISOString(), quantity,
  });
}

function applyDemoDemand(state: MockState, request: ShelterRequest, target: number, cancelling: boolean) {
  const now = new Date().toISOString();
  const active = state.deliveries?.filter((task) => task.requestId === request.requestId) ?? [];
  let excess = cancelling ? request.allocatedQuantity : Math.max(0, request.allocatedQuantity + request.deliveredQuantity - target);
  for (const task of active.filter(unpicked)) {
    if (excess <= 0) break;
    excess -= task.quantity;
    moveUnpicked(state, task, 'CANCELLED', now);
  }
  for (const task of active.filter((delivery) => delivery.status === 'IN_TRANSIT')) {
    task.reallocationRequired = excess > 0;
    if (task.reallocationRequired) excess -= task.remainingQuantity;
  }
  if (cancelling) request.status = 'CANCELLED';
  else request.quantity = target;
  updateRequestTotals(request, 0, 0, now);
  writeAudit(state, request.requestId, cancelling ? 'CANCELLED_REQUEST' : 'UPDATED_DEMAND', 'Shelter updated demand');
}

function demoShelter(id: string, name?: string) {
  return id === 'S101' ? { shelterId: id, name: name ?? 'Gandhi Maidan Shelter', location: { latitude: 25.6198, longitude: 85.1465 } }
    : { shelterId: id, name: name ?? 'Rajendra Nagar Shelter', location: { latitude: 25.5908, longitude: 85.1615 } };
}

function distanceKm(a: GeoPoint, b: GeoPoint) {
  const rad = Math.PI / 180;
  const halfChord = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(halfChord));
}

function dispatchState(): MockState {
  const state = readState();
  const now = new Date().toISOString();
  const due = state.deliveries?.filter((task) => unpicked(task) && task.expiresAt <= now) ?? [];
  due.forEach((task) => moveUnpicked(state, task, 'EXPIRED', now));
  if (due.length) writeState(state);
  return state;
}

function getTask(state: MockState, id: string, actorId: string, shelterId?: string): Delivery {
  const task = state.deliveries?.find((item) => item.deliveryId === id);
  if (!task) throw new ApiClientError('Delivery not found.', 404, 'NOT_FOUND');
  if (shelterId ? task.shelterId !== shelterId : task.volunteerId !== actorId) {
    throw new ApiClientError('You cannot update this delivery.', 403, 'FORBIDDEN');
  }
  return task;
}

function reservationView(task: Delivery, status: ReservationStatus): Reservation {
  return { ...task, status };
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
    if (!payload.photoKeys.length) throw new ApiClientError('Attach at least one donation photo', 400, 'VALIDATION_ERROR');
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
      pickupLabel: payload.pickupLabel,
      photoOverview: {
        summary: payload.photoOverviewLanguage === 'hi'
          ? 'नमूना समीक्षा: तस्वीरों में घिसाव, दाग या फटने के निशान देखें। संग्रह केंद्र सामान की वास्तविक स्थिति जाँचेगा।'
          : 'Sample review: look for wear, stains, or tears in the photos. The collection centre will confirm the condition in person.',
        language: payload.photoOverviewLanguage ?? 'en',
        sample: true,
      },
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

    if (availableLoose(state, centerId, payload.itemType) + payload.delta < 0) {
      throw new ApiClientError(
        'The adjustment exceeds unbundled available inventory.',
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
    if (!stock || availableLoose(state, payload.centerId, payload.itemType) < payload.quantity) {
      throw new ApiClientError(
        `Only ${Math.max(0, availableLoose(state, payload.centerId, payload.itemType))} unbundled ${payload.itemType.toLowerCase()}s available to bundle.`,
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
      qrTokenId: generateDemoQrTokenId(),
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
        throw new ApiClientError('Quantity cannot be below units already received.', 409, 'STATE_CONFLICT');
      }
      applyDemoDemand(state, req, payload.quantity, false);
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
    if (req.status === 'FULFILLED' || req.status === 'CANCELLED') {
      throw new ApiClientError('This request is closed.', 409, 'STATE_CONFLICT');
    }
    applyDemoDemand(state, req, req.quantity, true);
    writeState(state);
    return req;
  },

  getVolunteer(): VolunteerProfile {
    return demoVolunteer(dispatchState());
  },

  setAvailability(status: 'AVAILABLE' | 'OFFLINE'): VolunteerProfile {
    const state = dispatchState();
    state.volunteer = { ...demoVolunteer(state), status };
    writeState(state);
    return state.volunteer;
  },

  getOffers(actorId: string): TaskOffer[] {
    const state = dispatchState();
    const profile = demoVolunteer(state);
    if (profile.status !== 'AVAILABLE' || state.deliveries?.some((task) =>
      task.volunteerId === actorId && (unpicked(task) || task.status === 'IN_TRANSIT'))) return [];

    return state.requests.filter((request) => ['OPEN', 'PARTIALLY_ALLOCATED'].includes(request.status)).flatMap((request) => {
      const maxQuantity = Math.min(profile.capacityUnits, request.quantity - request.allocatedQuantity - request.deliveredQuantity);
      return state.centres.flatMap((centre) => {
        const bundle = state.bundles.filter((item) => item.centerId === centre.centerId && item.itemType === request.itemType &&
          item.status === 'AVAILABLE' && item.quantity <= maxQuantity).sort((a, b) => b.quantity - a.quantity)[0];
        const loose = Math.min(maxQuantity, availableLoose(state, centre.centerId, request.itemType));
        const useBundle = bundle && bundle.quantity >= loose;
        const quantity = useBundle ? bundle.quantity : loose;
        if (quantity <= 0) return [];
        return [{
          centerId: centre.centerId, centerName: centre.name, shelterId: request.shelterId,
          shelterName: request.shelterName ?? request.shelterId, requestId: request.requestId,
          pickupStop: { name: centre.name, location: centre.location },
          dropoffStop: demoShelter(request.shelterId, request.shelterName),
          quantity, itemType: request.itemType, urgency: request.urgency, ...(useBundle && { bundleId: bundle.bundleId }),
        }];
      });
    });
  },

  claimOffer(offer: TaskOffer, actorId: string, key: string): Reservation {
    const state = dispatchState();
    const fingerprint = JSON.stringify([offer.centerId, offer.requestId, offer.itemType, offer.quantity, offer.bundleId]);
    const replay = state.claimReplays?.[`${actorId}:${key}`];
    if (replay) {
      if (replay.fingerprint !== fingerprint) throw new ApiClientError('The claim key was already used.', 409, 'STATE_CONFLICT');
      return replay.result;
    }
    const eligible = this.getOffers(actorId).find((item) => item.centerId === offer.centerId && item.requestId === offer.requestId &&
      item.itemType === offer.itemType && item.quantity === offer.quantity && item.bundleId === offer.bundleId);
    if (!eligible) throw new ApiClientError('This pickup is no longer available.', 409, 'INSUFFICIENT_INVENTORY');

    const now = new Date().toISOString();
    if (!offer.bundleId) {
      state.bundles.unshift({
        bundleId: randomId('B'), centerId: offer.centerId, itemType: offer.itemType, quantity: offer.quantity,
        status: 'RESERVED', qrTokenId: generateDemoQrTokenId(), createdAt: now, updatedAt: now,
      });
    }
    const task: Delivery = {
      centerId: offer.centerId, itemType: offer.itemType, quantity: offer.quantity, requestId: offer.requestId,
      deliveryId: randomId('DL'), reservationId: randomId('RES'), shelterId: eligible.shelterId,
      volunteerId: actorId, bundleId: offer.bundleId ?? state.bundles[0].bundleId,
      status: 'ASSIGNED', deliveredQuantity: 0, remainingQuantity: offer.quantity,
      expiresAt: new Date(Date.parse(now) + 600000).toISOString(), createdAt: now, updatedAt: now,
    };
    const { request, stock, bundle } = taskParts(state, task);
    stock.available -= task.quantity;
    stock.reserved += task.quantity;
    stock.updatedAt = now;
    bundle.status = 'RESERVED';
    bundle.updatedAt = now;
    updateRequestTotals(request, task.quantity, 0, now);
    (state.deliveries ??= []).unshift(task);
    const result = reservationView(task, 'ACTIVE');
    (state.claimReplays ??= {})[`${actorId}:${key}`] = { fingerprint, result };
    writeState(state);
    return result;
  },

  listDeliveries(actorId: string, shelterId?: string): Delivery[] {
    return (dispatchState().deliveries ?? []).filter((task) =>
      shelterId ? task.shelterId === shelterId && task.pendingReceipt : task.volunteerId === actorId);
  },

  getDelivery(id: string, actorId: string): Delivery {
    const state = dispatchState();
    const task = getTask(state, id, actorId);
    const centre = state.centres.find(({ centerId }) => centerId === task.centerId);
    const request = state.requests.find(({ requestId }) => requestId === task.requestId);
    return {
      ...task,
      pickupStop: centre && { name: centre.name, location: centre.location },
      dropoffStop: demoShelter(task.shelterId, request?.shelterName),
    };
  },

  updateReservation(id: string, actorId: string, operation: 'confirm' | 'cancel'): void {
    const state = dispatchState();
    const task = getTask(state, id, actorId);
    if (operation === 'cancel' && task.status === 'CANCELLED') return;
    if (operation === 'confirm' && task.status === 'PICKUP_PENDING') return;
    if (!unpicked(task)) throw new ApiClientError('This reservation is no longer active.', 409, 'STATE_CONFLICT');
    const now = new Date().toISOString();
    if (operation === 'confirm') {
      task.status = 'PICKUP_PENDING';
      task.updatedAt = now;
    } else moveUnpicked(state, task, 'CANCELLED', now);
    writeState(state);
  },

  pickup(id: string, actorId: string, token: string): Delivery {
    const state = dispatchState();
    const task = getTask(state, id, actorId);
    const { stock, bundle } = taskParts(state, task);
    if (bundle.qrTokenId !== token) throw new ApiClientError('The QR code belongs to another bundle.', 409, 'STATE_CONFLICT');
    if (task.status === 'IN_TRANSIT' || task.status === 'DELIVERED') {
      throw new ApiClientError('Pickup has already been recorded.', 409, 'ALREADY_SCANNED');
    }
    if (task.status !== 'PICKUP_PENDING') throw new ApiClientError('This delivery is not ready for pickup.', 409, 'STATE_CONFLICT');
    const now = new Date().toISOString();
    task.status = 'IN_TRANSIT';
    task.updatedAt = now;
    stock.reserved -= task.quantity;
    stock.pickedUp += task.quantity;
    stock.updatedAt = now;
    bundle.status = 'PICKED_UP';
    bundle.updatedAt = now;
    writeState(state);
    return task;
  },

  completeDelivery(id: string, actorId: string, input: ReceiptInput, key: string, shelterId?: string): Delivery {
    const state = dispatchState();
    const task = getTask(state, id, actorId, shelterId);
    const fingerprint = JSON.stringify(input);
    const replayKey = `${actorId}:${id}:${key}`;
    const replay = state.receiptReplays?.[replayKey];
    if (replay) {
      if (replay.fingerprint !== fingerprint) throw new ApiClientError('The receipt key was already used.', 409, 'STATE_CONFLICT');
      return replay.result;
    }
    if (task.status !== 'IN_TRANSIT') throw new ApiClientError('This delivery is no longer in transit.', 409, 'STATE_CONFLICT');
    const now = new Date().toISOString();
    const quantity = input.deliveredQuantity;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > task.remainingQuantity) {
      throw new ApiClientError('Enter a quantity within the remaining pickup.', 422, 'VALIDATION_ERROR');
    }
    if (!shelterId) {
      if (task.reallocationRequired || task.pendingReceipt || quantity === 0) throw new ApiClientError('A positive drop-off without a pending receipt is required.', 409, 'STATE_CONFLICT');
      task.pendingReceipt = { receiptId: randomId('RC'), reportedAt: now, reportedQuantity: quantity, notes: input.notes };
    } else {
      const pending = task.pendingReceipt;
      if (!pending || input.receiptId !== pending.receiptId) throw new ApiClientError('The pending receipt changed.', 409, 'STATE_CONFLICT');
      if (quantity > pending.reportedQuantity || (quantity !== pending.reportedQuantity && !input.notes)) {
        throw new ApiClientError('Confirm the reported quantity or enter a lower quantity and a note.', 422, 'VALIDATION_ERROR');
      }
      const { request, stock, bundle } = taskParts(state, task);
      stock.pickedUp -= quantity;
      stock.delivered += quantity;
      stock.updatedAt = now;
      task.deliveredQuantity += quantity;
      task.remainingQuantity -= quantity;
      delete task.pendingReceipt;
      updateRequestTotals(request, -quantity, quantity, now);
      if (task.remainingQuantity === 0) {
        task.status = 'DELIVERED';
        bundle.status = 'DELIVERED';
        bundle.updatedAt = now;
      }
    }
    task.updatedAt = now;
    (state.receiptReplays ??= {})[replayKey] = { fingerprint, result: { ...task } };
    writeState(state);
    return task;
  },


  adminSnapshot(): MapSnapshot {
    const state = dispatchState();
    const volunteer = demoVolunteer(state);
    const shelters = Array.from(new Map(state.requests.map((request) => [
      request.shelterId, demoShelter(request.shelterId, request.shelterName),
    ])).values());
    const active = (state.deliveries ?? []).filter((task) => unpicked(task) || task.status === 'IN_TRANSIT');
    return {
      centres: state.centres.map((centre) => ({ centerId: centre.centerId, name: centre.name, location: centre.location,
        inventory: Object.values(centre.inventory ?? {}) })),
      shelters,
      volunteers: volunteer.status === 'AVAILABLE' && volunteer.location && !active.some((task) => task.volunteerId === volunteer.volunteerId)
        ? [{ volunteerId: volunteer.volunteerId, vehicleType: volunteer.vehicleType, location: volunteer.location, carryingCapacity: volunteer.capacityUnits }] : [],
      requests: state.requests.filter((request) => ['OPEN', 'PARTIALLY_ALLOCATED'].includes(request.status)).map((request) => ({
        ...request, items: [{
          itemType: request.itemType, requestedQuantity: request.quantity, allocatedQuantity: request.allocatedQuantity,
          fulfilledQuantity: request.deliveredQuantity, outstandingQuantity: Math.max(0, request.quantity - request.allocatedQuantity - request.deliveredQuantity),
        }],
      })),
      activeDeliveries: active.map((task) => ({
        ...task, hasPendingReceipt: Boolean(task.pendingReceipt), reallocationRequired: Boolean(task.reallocationRequired),
        urgency: state.requests.find((request) => request.requestId === task.requestId)?.urgency ?? 'MEDIUM',
        route: [volunteer.location, unpicked(task) ? state.centres.find((centre) => centre.centerId === task.centerId)?.location : undefined,
          demoShelter(task.shelterId).location].filter((location) => location !== undefined),
      })),
    };
  },

  adminRecommend(requestId: string, itemType: ItemType): Recommendation {
    const state = dispatchState();
    const volunteer = demoVolunteer(state);
    const offers = this.getOffers(volunteer.volunteerId).filter((offer) => offer.requestId === requestId && offer.itemType === itemType);
    const recommendations = offers.map((offer) => {
      const pickup = state.centres.find((centre) => centre.centerId === offer.centerId)!.location;
      const destination = demoShelter(offer.shelterId).location;
      const origin = volunteer.location!;
      const distance = distanceKm(origin, pickup) + distanceKm(pickup, destination);
      const scoreBreakdown = { deliveryFeasibility: Math.max(0, 1 - distance / 50), urgency: 1,
        stockSuitability: offer.quantity / (this.getRequest(requestId).quantity), volunteerSuitability: offer.quantity / volunteer.capacityUnits };
      return {
        origin, pickup, destination, scoreBreakdown,
        score: 0.35 * scoreBreakdown.deliveryFeasibility + 0.3 * scoreBreakdown.urgency +
          0.2 * scoreBreakdown.stockSuitability + 0.15 * scoreBreakdown.volunteerSuitability,
        allocations: [{ centerId: offer.centerId, centerName: offer.centerName, bundleId: offer.bundleId, allocatedQuantity: offer.quantity }],
        volunteer: { volunteerId: volunteer.volunteerId, name: volunteer.name, vehicleType: volunteer.vehicleType, capacityUnits: volunteer.capacityUnits },
        routeEstimate: { distanceKm: distance, durationMinutes: distance * 2.4, source: 'HAVERSINE_ESTIMATE' },
      };
    }).sort((a, b) => b.score - a.score);
    return { itemType, recommendations, splitRecommendation: [] };
  },

  adminAssign(input: Assignment, key: string, reason = 'Approved recommendation'): Reservation {
    const offer = this.getOffers(input.volunteerId).find((item) => item.requestId === input.requestId &&
      item.centerId === input.centerId && item.itemType === input.itemType && item.quantity === input.quantity && item.bundleId === input.bundleId);
    if (!offer) throw new ApiClientError('This demo pickup is unavailable.', 409, 'STATE_CONFLICT');
    const reservation = this.claimOffer(offer, input.volunteerId, key);
    const state = readState();
    writeAudit(state, input.requestId, 'ASSIGNED', reason, input.quantity);
    writeState(state);
    return reservation;
  },

  adminDestinations(deliveryId: string): Destination[] {
    const state = dispatchState();
    const task = state.deliveries?.find((delivery) => delivery.deliveryId === deliveryId);
    const origin = demoVolunteer(state).location;
    if (!task?.reallocationRequired || task.pendingReceipt || !origin) return [];
    return this.adminSnapshot().requests.filter((request) => request.shelterId !== task.shelterId &&
      request.items.some((line) => line.itemType === task.itemType && line.outstandingQuantity >= task.remainingQuantity)).map((request) => {
      const shelter = demoShelter(request.shelterId);
      return { ...shelter, shelterName: shelter.name, requestId: request.requestId, urgency: request.urgency,
        distanceKm: distanceKm(origin, shelter.location) };
    }).sort((a, b) => a.distanceKm - b.distanceKm);
  },

  adminReassign(deliveryId: string, target: { requestId: string } | { volunteerId: string }, reason: string) {
    const state = dispatchState();
    const task = state.deliveries?.find((delivery) => delivery.deliveryId === deliveryId);
    if (!task || !('requestId' in target) || !this.adminDestinations(deliveryId).some(({ requestId }) => requestId === target.requestId)) {
      throw new ApiClientError('No eligible alternative is available.', 409, 'STATE_CONFLICT');
    }
    const source = taskParts(state, task).request;
    const destination = state.requests.find((request) => request.requestId === target.requestId)!;
    const now = new Date().toISOString();
    updateRequestTotals(source, -task.remainingQuantity, 0, now);
    updateRequestTotals(destination, task.remainingQuantity, 0, now);
    task.requestId = destination.requestId;
    task.shelterId = destination.shelterId;
    task.reallocationRequired = false;
    task.updatedAt = now;
    writeAudit(state, source.requestId, 'REDIRECTED_OUT', reason, task.remainingQuantity);
    writeAudit(state, destination.requestId, 'REDIRECTED_IN', reason, task.remainingQuantity);
    writeState(state);
  },

  adminEmergency(requestId: string, reason: string) {
    const state = readState();
    const request = state.requests.find((item) => item.requestId === requestId);
    if (!request || request.status === 'CANCELLED' || request.status === 'FULFILLED') throw new ApiClientError('Request is closed.', 409, 'STATE_CONFLICT');
    request.urgency = 'CRITICAL';
    request.emergencyReason = reason;
    writeAudit(state, requestId, 'EMERGENCY', reason);
    writeState(state);
  },

  adminAudit(requestId: string) {
    return readState().audit?.[requestId] ?? [];
  },

  adminRoute(points: GeoPoint[]): RoutePreview {
    const totalDistanceKm = points.slice(1).reduce((sum, point, i) => sum + distanceKm(points[i], point), 0);
    return { totalDistanceKm, totalDurationMinutes: totalDistanceKm * 2.4, source: 'HAVERSINE_ESTIMATE', geometry: null };
  },

};
