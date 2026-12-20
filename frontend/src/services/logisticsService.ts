import { apiClient, ApiClientError } from './apiClient';
import { readDemoPhoto, saveDemoPhoto } from './demoDonationPhotos';
import { mockStore } from './mockStore';
import type {
  AdjustStockPayload,
  Bundle,
  CentreProfile,
  CreateBundlePayload,
  CreateDonationPayload,
  CreateRequestPayload,
  Donation,
  DonationPhotoOverview,
  InventoryAggregate,
  ShelterRequest,
  GeoPoint,
  UpdateRequestPayload,
  UploadUrlRequest,
  UploadUrlResponse,
  VerifyDonationPayload,
} from '../types/domain';

export interface ServiceContext {
  useMock: boolean;
  actorId?: string;
  actorName?: string;
}

export function shouldUseMockData(isDemoSession: boolean): boolean {
  return isDemoSession;
}

type Envelope<T> = { data: T; nextCursor?: string };
type LiveDonation = Omit<Donation, 'fulfilmentMethod'> & {
  fulfilmentMethod: 'DROP_OFF' | 'PICKUP';
  photos?: Array<{ objectKey: string }>;
  acceptedItems?: Donation['items'];
};
interface RequestLine {
  itemType: ShelterRequest['itemType'];
  requestedQuantity: number;
  allocatedQuantity: number;
  fulfilledQuantity: number;
}
type LiveRequest = Omit<ShelterRequest, 'itemType' | 'quantity' | 'allocatedQuantity' | 'deliveredQuantity'> & {
  items: RequestLine[];
};

function donationView(donation: LiveDonation): Donation {
  return {
    ...donation,
    fulfilmentMethod: donation.fulfilmentMethod === 'DROP_OFF' ? 'DROPOFF' : 'PICKUP',
    photoKeys: donation.photos?.map((photo) => photo.objectKey),
    verifiedItems: donation.acceptedItems,
  };
}

function requestView(request: LiveRequest): ShelterRequest {
  return {
    ...request,
    itemType: request.items[0].itemType,
    quantity: request.items.reduce((sum, item) => sum + item.requestedQuantity, 0),
    allocatedQuantity: request.items.reduce((sum, item) => sum + item.allocatedQuantity, 0),
    deliveredQuantity: request.items.reduce((sum, item) => sum + item.fulfilledQuantity, 0),
  };
}

function demoOnly(message: string): never {
  throw new ApiClientError(message, 0, 'FEATURE_UNAVAILABLE');
}

async function listAll<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page: Envelope<T[]> = await apiClient.get(cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path);
    items.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

export async function requestDonationUploadUrl(
  payload: UploadUrlRequest,
  ctx: ServiceContext,
): Promise<UploadUrlResponse> {
  if (ctx.useMock) {
    return mockStore.createUploadUrl(payload);
  }
  const { data } = await apiClient.post<Envelope<UploadUrlResponse>>(
    '/donations/upload-url',
    payload,
  );
  return data;
}

export async function uploadFileToPresignedUrl(
  uploadUrl: string,
  file: File,
  requiredHeaders?: Record<string, string>,
): Promise<void> {
  if (uploadUrl.startsWith('mock-s3://')) {
    await saveDemoPhoto(new URL(uploadUrl).pathname.slice(1), file);
    return;
  }

  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': file.type,
        ...requiredHeaders,
      },
      body: file,
    });
  } catch (err) {
    throw new ApiClientError(
      err instanceof Error ? err.message : 'Photo upload to S3 failed.',
      0,
      'NETWORK_ERROR',
    );
  }

  if (!response.ok) {
    throw new ApiClientError(
      `S3 upload failed with HTTP ${response.status}.`,
      response.status,
      'INTERNAL_ERROR',
    );
  }
}

export async function getStaffPhotoOverview(donationId: string, useMock: boolean) {
  if (useMock) return mockStore.getDonation(donationId).photoOverview ?? null;
  return (await apiClient.get<Envelope<DonationPhotoOverview | null>>(
    `/donations/${encodeURIComponent(donationId)}/photo-overview`,
  )).data;
}

export async function listDonationPhotoUrls(donation: Donation, useMock: boolean): Promise<string[]> {
  if (!useMock) {
    return (await apiClient.get<Envelope<string[]>>(`/donations/${encodeURIComponent(donation.donationId)}/photos`)).data;
  }
  const photos = await Promise.all((donation.photoKeys ?? []).map(async (key) => {
    if (key.endsWith('/sample-pack.jpg')) return import.meta.env.BASE_URL + 'relief-pack.webp';
    const image = await readDemoPhoto(key);
    return image ? URL.createObjectURL(image) : '';
  }));
  return photos.filter(Boolean);
}

export type PickupSearchResult = { label: string; location: GeoPoint };

export async function searchPickupLocations(query: string, language: 'en' | 'hi', useMock: boolean): Promise<PickupSearchResult[]> {
  if (!useMock) {
    return (await apiClient.post<Envelope<PickupSearchResult[]>>('/donations/pickup-search', { query, language })).data;
  }
  const places: PickupSearchResult[] = [
    { label: 'Gandhi Maidan, Patna', location: { latitude: 25.6184, longitude: 85.1446 } },
    { label: 'Patna Junction, Patna', location: { latitude: 25.6034, longitude: 85.1379 } },
    { label: 'Rajendra Nagar, Patna', location: { latitude: 25.6084, longitude: 85.1633 } },
  ];
  return places.filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()));
}

export async function createDonation(
  payload: CreateDonationPayload,
  ctx: ServiceContext,
): Promise<Donation> {
  if (ctx.useMock) {
    const { photoOverview, ...donation } = mockStore.createDonation(
      ctx.actorId || 'U-DONOR-1',
      ctx.actorName || 'Demo Donor',
      payload,
    );
    return donation;
  }
  const { photoKeys, ...input } = payload;
  const { data } = await apiClient.post<Envelope<LiveDonation>>('/donations', {
    ...input,
    fulfilmentMethod: input.fulfilmentMethod === 'DROPOFF' ? 'DROP_OFF' : 'PICKUP',
    photos: photoKeys.map((objectKey) => ({ objectKey })),
  });
  return donationView(data);
}

export async function listMyDonations(ctx: ServiceContext): Promise<Donation[]> {
  if (ctx.useMock) {
    return mockStore.listDonations(ctx.actorId).map(({ photoOverview, ...donation }) => donation);
  }
  return (await listAll<LiveDonation>('/donations/my')).map(donationView);
}

export async function listCentreDonations(
  ctx: ServiceContext,
): Promise<Donation[]> {
  if (ctx.useMock) {
    return mockStore.listDonations();
  }
  return [];
}

export async function getDonationById(
  donationId: string,
  ctx: ServiceContext,
): Promise<Donation> {
  if (ctx.useMock) {
    const { photoOverview, ...donation } = mockStore.getDonation(donationId);
    return donation;
  }
  return donationView((await apiClient.get<Envelope<LiveDonation>>(`/donations/${encodeURIComponent(donationId)}`)).data);
}

export async function verifyDonation(
  donationId: string,
  payload: VerifyDonationPayload,
  ctx: ServiceContext,
): Promise<Donation> {
  if (ctx.useMock) {
    return mockStore.verifyDonation(
      donationId,
      ctx.actorId || 'U-CENTRE-1',
      payload,
    );
  }
  const donation = await getDonationById(donationId, ctx);
  const acceptedItems = payload.decision === 'ACCEPT'
    ? payload.verifiedItems.filter((item) => item.quantity > 0)
    : [];
  const rejectedItems = (['BLANKET', 'JACKET'] as const).flatMap((itemType) => {
    const total = (items: Donation['items']) => items
      .filter((item) => item.itemType === itemType)
      .reduce((sum, item) => sum + item.quantity, 0);
    const quantity = total(donation.items) - total(acceptedItems);
    return quantity > 0 ? [{ itemType, quantity }] : [];
  });
  const { data } = await apiClient.post<Envelope<{ donation: LiveDonation }>>(
    `/donations/${encodeURIComponent(donationId)}/verify`,
    { centerId: payload.centerId, acceptedItems, rejectedItems, verificationNotes: payload.notes },
  );
  return donationView(data.donation);
}

export async function listCentres(
  ctx: ServiceContext,
): Promise<CentreProfile[]> {
  if (ctx.useMock) {
    return mockStore.listCentres();
  }
  const centres = await listAll<Omit<CentreProfile, 'location'> & {
    location: string; latitude: number; longitude: number;
  }>('/centres');
  return centres.map((centre) => ({
    ...centre,
    address: centre.location,
    location: { latitude: centre.latitude, longitude: centre.longitude },
  }));
}

export async function getCentreInventory(
  centerId: string,
  ctx: ServiceContext,
): Promise<InventoryAggregate[]> {
  if (ctx.useMock) {
    return mockStore.getCentreInventory(centerId);
  }
  const { data } = await apiClient.get<Envelope<{ items: InventoryAggregate[] }>>(
    `/centres/${encodeURIComponent(centerId)}/inventory`,
  );
  return data.items;
}

export async function adjustCentreStock(
  centerId: string,
  payload: AdjustStockPayload,
  ctx: ServiceContext,
): Promise<InventoryAggregate> {
  if (ctx.useMock) {
    return mockStore.adjustCentreStock(centerId, payload);
  }
  if (payload.delta <= 0) return demoOnly('Stock reductions are available in demo mode.');
  const { data } = await apiClient.post<Envelope<{ inventory: InventoryAggregate[] }>>(
    `/centres/${encodeURIComponent(centerId)}/stock`,
    {
      itemType: payload.itemType,
      quantity: payload.delta,
      sourceType: 'ADJUSTMENT',
      sourceId: payload.referenceId || crypto.randomUUID(),
      reason: payload.reason,
    },
  );
  const updated = data.inventory.find((item) => item.itemType === payload.itemType);
  if (!updated) throw new ApiClientError('Updated stock was missing from the response.', 500);
  return updated;
}

export async function listCentreBundles(
  centerId: string,
  ctx: ServiceContext,
): Promise<Bundle[]> {
  if (!centerId) {
    return [];
  }
  if (ctx.useMock) {
    return mockStore.listCentreBundles(centerId);
  }
  return listAll<Bundle>(`/centres/${encodeURIComponent(centerId)}/bundles`);
}

export async function createBundle(
  payload: CreateBundlePayload,
  ctx: ServiceContext,
): Promise<Bundle> {
  if (ctx.useMock) {
    return mockStore.createBundle(payload);
  }
  const { data } = await apiClient.post<Envelope<Bundle>>('/bundles', payload);
  return data;
}

export async function createShelterRequest(
  shelterId: string,
  payload: CreateRequestPayload,
  ctx: ServiceContext,
): Promise<ShelterRequest> {
  if (ctx.useMock) {
    return mockStore.createRequest(shelterId, payload);
  }
  const { itemType, quantity, ...details } = payload;
  const { data } = await apiClient.post<Envelope<LiveRequest>>(
    `/shelters/${encodeURIComponent(shelterId)}/requests`,
    { ...details, items: [{ itemType, quantity }] },
  );
  return requestView(data);
}

export async function registerShelter(input: GeoPoint & { name: string; location: string }): Promise<string> {
  const { data } = await apiClient.post<Envelope<{ shelterId: string }>>('/shelters', input);
  return data.shelterId;
}

export async function listShelterRequests(
  shelterId: string,
  ctx: ServiceContext,
): Promise<ShelterRequest[]> {
  if (!shelterId) return [];
  if (ctx.useMock) return mockStore.listRequests().filter((request) => request.shelterId === shelterId);
  return (await listAll<LiveRequest>(`/shelters/${encodeURIComponent(shelterId)}/requests`)).map(requestView);
}

export async function getRequestById(
  requestId: string,
  ctx: ServiceContext,
): Promise<ShelterRequest> {
  if (ctx.useMock) {
    return mockStore.getRequest(requestId);
  }
  const { data } = await apiClient.get<Envelope<LiveRequest>>(`/requests/${encodeURIComponent(requestId)}`);
  return requestView(data);
}

export async function updateShelterRequest(
  requestId: string,
  payload: UpdateRequestPayload,
  ctx: ServiceContext,
): Promise<ShelterRequest> {
  if (ctx.useMock) {
    return mockStore.updateRequest(requestId, payload);
  }
  const { quantity, ...details } = payload;
  const request = await getRequestById(requestId, ctx);
  const { data } = await apiClient.patch<Envelope<LiveRequest>>(
    `/requests/${encodeURIComponent(requestId)}`,
    { ...details, ...(quantity !== undefined && request.items?.length === 1
      ? { items: [{ itemType: request.itemType, quantity }] }
      : {}) },
  );
  return requestView(data);
}

export async function cancelShelterRequest(
  requestId: string,
  ctx: ServiceContext,
): Promise<ShelterRequest> {
  if (ctx.useMock) {
    return mockStore.cancelRequest(requestId);
  }
  return requestView((await apiClient.post<Envelope<LiveRequest>>(
    `/requests/${encodeURIComponent(requestId)}/cancel`, {},
  )).data);
}
