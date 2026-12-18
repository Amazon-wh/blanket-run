import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { ApiClientError } from '../../services/apiClient';
import {
  createDonation,
  getDonationById,
  listMyDonations,
  requestDonationUploadUrl,
  shouldUseMockData,
  uploadFileToPresignedUrl,
} from '../../services/logisticsService';
import { mockStore } from '../../services/mockStore';
import type {
  Donation,
  DonationItem,
  FulfilmentMethod,
  ItemCondition,
  ItemType,
} from '../../types/domain';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS = 5;

export function DonorOverviewPage() {
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);

  const [items, setItems] = useState<DonationItem[]>([
    { itemType: 'BLANKET', quantity: 10, condition: 'GOOD' },
  ]);
  const [fulfilmentMethod, setFulfilmentMethod] =
    useState<FulfilmentMethod>('DROPOFF');
  const [latitude, setLatitude] = useState('25.5941');
  const [longitude, setLongitude] = useState('85.1376');
  const [notes, setNotes] = useState('');
  const [photoKeys, setPhotoKeys] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [recentDonations, setRecentDonations] = useState<Donation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  const loadDonations = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await listMyDonations({
        useMock,
        actorId: user?.userId,
        actorName: user?.name,
      });
      setRecentDonations(list);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`[${err.code}] ${err.message}`);
      }
    } finally {
      setLoadingList(false);
    }
  }, [useMock, user?.name, user?.userId]);

  useEffect(() => {
    void loadDonations();
  }, [loadDonations]);

  const updateItemRow = (
    index: number,
    patch: Partial<DonationItem>,
  ) => {
    setItems((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      { itemType: 'JACKET', quantity: 5, condition: 'GOOD' },
    ]);
  };

  const removeItemRow = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handlePhotoSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (photoKeys.length >= MAX_PHOTOS) {
      setError(`You can attach at most ${MAX_PHOTOS} photos per donation.`);
      e.target.value = '';
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError('Please select a JPEG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }

    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
      setError('Image size must be between 1 byte and 10 MB.');
      e.target.value = '';
      return;
    }

    setUploadingPhoto(true);
    setError(null);
    setUploadStatus('Requesting presigned S3 upload URL...');

    try {
      const uploadMeta = await requestDonationUploadUrl(
        {
          contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
          fileSizeBytes: file.size,
        },
        ctx,
      );
      setUploadStatus('Uploading image...');
      await uploadFileToPresignedUrl(
        uploadMeta.uploadUrl,
        file,
        uploadMeta.requiredHeaders,
      );
      setPhotoKeys((prev) => [...prev, uploadMeta.objectKey]);
      setUploadStatus(`Uploaded: ${uploadMeta.objectKey}`);
    } catch (err) {
      setUploadStatus(null);
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Failed to upload photo.',
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (items.length === 0 || items.some((i) => i.quantity <= 0)) {
      setError('Each donated item must have a positive quantity.');
      return;
    }

    let pickupLocation;
    if (fulfilmentMethod === 'PICKUP') {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180
      ) {
        setError('Enter valid pickup latitude (-90..90) and longitude (-180..180).');
        return;
      }
      pickupLocation = { latitude: lat, longitude: lng };
    }

    setSubmitting(true);
    try {
      const created = await createDonation(
        {
          items,
          fulfilmentMethod,
          pickupLocation,
          photoKeys: photoKeys.length > 0 ? photoKeys : undefined,
          notes: notes.trim() || undefined,
        },
        ctx,
      );
      setSuccessMessage(
        `Donation ${created.donationId} created (${created.status}).`,
      );
      setNotes('');
      setPhotoKeys([]);
      setUploadStatus(null);
      await loadDonations();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to submit donation.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <DataModeBanner
        useMock={useMock}
        onResetMock={() => {
          mockStore.reset();
          void loadDonations();
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Donor Portal — Submit Donation
          </h1>
          <p className="text-sm text-slate-600">
            Register blankets or jackets, attach item photos, and track
            collection-centre verification.
          </p>
        </div>
        <Link
          to="/donor/donations"
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          View All My Donations →
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Donation Items
            </h2>
            <button
              type="button"
              onClick={addItemRow}
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              + Add Item
            </button>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-12 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 items-end"
              >
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700">
                    Item Type
                  </label>
                  <select
                    value={item.itemType}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        itemType: e.target.value as ItemType,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="BLANKET">Blanket</option>
                    <option value="JACKET">Jacket</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={item.quantity}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700">
                    Condition
                  </label>
                  <select
                    value={item.condition}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        condition: e.target.value as ItemCondition,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="NEW">New</option>
                    <option value="GOOD">Good (Clean)</option>
                    <option value="FAIR">Fair (Usable)</option>
                  </select>
                </div>

                <div className="sm:col-span-1 flex justify-end">
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="text-xs font-medium text-rose-600 hover:text-rose-800 px-1 py-1.5"
                      title="Remove item"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Fulfilment Method
              </label>
              <select
                value={fulfilmentMethod}
                onChange={(e) =>
                  setFulfilmentMethod(e.target.value as FulfilmentMethod)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="DROPOFF">Drop off at Collection Centre</option>
                <option value="PICKUP">Request Volunteer Pickup</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                {useMock
                  ? 'Item Photo (demo upload · max 10 MB, up to 5)'
                  : 'Item Photo (JPEG, PNG, WebP · max 10 MB, up to 5)'}
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoSelect}
                disabled={uploadingPhoto || photoKeys.length >= MAX_PHOTOS}
                className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200 disabled:opacity-60"
              />
              {uploadStatus && (
                <p className="mt-1 text-[11px] text-slate-600">{uploadStatus}</p>
              )}
              {photoKeys.length > 0 && (
                <p className="mt-1 text-[11px] text-emerald-700 font-medium">
                  {photoKeys.length}/{MAX_PHOTOS} photo(s) attached
                </p>
              )}
            </div>
          </div>

          {fulfilmentMethod === 'PICKUP' && (
            <div className="grid gap-4 sm:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pickup Latitude
                </label>
                <input
                  type="text"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pickup Longitude
                </label>
                <input
                  type="text"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Notes for Collection Centre
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Packed in 2 labelled bags, clean fleece blankets"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {successMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || uploadingPhoto}
            className="w-full sm:w-auto rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Submit Donation'}
          </button>
        </form>

        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Recent Submissions
            </h2>
            <span className="text-xs text-slate-500">
              {recentDonations.length} total
            </span>
          </div>

          {loadingList ? (
            <p className="mt-4 text-sm text-slate-500">Loading donations...</p>
          ) : recentDonations.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No donations yet. Submit your first batch on the left.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {recentDonations.slice(0, 5).map((donation) => (
                <li
                  key={donation.donationId}
                  className="rounded-lg border border-slate-200 p-3 hover:border-slate-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      to={`/donor/donations/${donation.donationId}`}
                      className="text-xs font-mono font-semibold text-slate-900 hover:underline"
                    >
                      {donation.donationId}
                    </Link>
                    <StatusBadge value={donation.status} />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-700">
                    {donation.items
                      .map(
                        (i) =>
                          `${i.quantity}× ${i.itemType.toLowerCase()} (${i.condition.toLowerCase()})`,
                      )
                      .join(', ')}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {donation.fulfilmentMethod} ·{' '}
                    {new Date(donation.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function DonorDonationsPage() {
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    listMyDonations({
      useMock,
      actorId: user?.userId,
      actorName: user?.name,
    })
      .then(setDonations)
      .catch((err) => {
        setError(
          err instanceof ApiClientError
            ? `[${err.code}] ${err.message}`
            : 'Unable to load donations.',
        );
      })
      .finally(() => setLoading(false));
  }, [useMock, user?.name, user?.userId]);

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={useMock} />

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">My Donations</h1>
          <p className="text-sm text-slate-600">
            Track collection-centre verification and inventory intake status.
          </p>
        </div>
        <Link
          to="/donor"
          className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          + New Donation
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-slate-500">Loading donations...</p>
        ) : donations.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            You have not submitted any donations yet.
          </p>
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Donation ID</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {donations.map((d) => (
                <tr key={d.donationId} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">
                    <Link
                      to={`/donor/donations/${d.donationId}`}
                      className="text-amber-700 hover:underline"
                    >
                      {d.donationId}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {d.items
                      .map((i) => `${i.quantity} ${i.itemType}`)
                      .join(', ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {d.fulfilmentMethod}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={d.status} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(d.updatedAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function DonorDonationDetailPage() {
  const { id } = useParams();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);

  const [donation, setDonation] = useState<Donation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getDonationById(id, {
      useMock,
      actorId: user?.userId,
      actorName: user?.name,
    })
      .then(setDonation)
      .catch((err) => {
        setError(
          err instanceof ApiClientError
            ? `[${err.code}] ${err.message}`
            : 'Unable to load donation.',
        );
      })
      .finally(() => setLoading(false));
  }, [id, useMock, user?.name, user?.userId]);

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={useMock} />

      <div className="flex items-center justify-between">
        <Link
          to="/donor/donations"
          className="text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          ← Back to My Donations
        </Link>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading donation {id}...
        </div>
      ) : error || !donation ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error || 'Donation not found.'}
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-semibold font-mono text-slate-900">
                {donation.donationId}
              </h1>
              <StatusBadge value={donation.status} />
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Fulfilment</dt>
                <dd className="font-medium text-slate-900">
                  {donation.fulfilmentMethod}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Assigned Centre</dt>
                <dd className="font-medium text-slate-900">
                  {donation.centerId || 'Pending assignment'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Photos Attached</dt>
                <dd className="font-medium text-slate-900">
                  {donation.photoKeys?.length ?? 0}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Submitted</dt>
                <dd className="font-medium text-slate-900">
                  {new Date(donation.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Submitted Items
              </h2>
              <ul className="mt-2 space-y-1.5 text-sm">
                {donation.items.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-1.5"
                  >
                    <span>
                      {item.itemType} ({item.condition})
                    </span>
                    <span className="font-semibold">{item.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>

            {donation.verifiedItems && (
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Verified Centre Quantities
                </h2>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {donation.verifiedItems.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between rounded-md bg-emerald-50 px-3 py-1.5 text-emerald-900"
                    >
                      <span>
                        {item.itemType} ({item.condition})
                      </span>
                      <span className="font-semibold">{item.quantity}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {donation.notes && (
              <p className="text-xs text-slate-600 border-t border-slate-100 pt-3">
                <span className="font-semibold">Notes:</span> {donation.notes}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Custody &amp; Verification Timeline
            </h2>
            {!donation.events || donation.events.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No audit events recorded yet.
              </p>
            ) : (
              <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
                {donation.events.map((ev) => (
                  <li key={ev.eventId} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <StatusBadge value={ev.status} />
                      <span className="text-[11px] text-slate-500">
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>
                    </div>
                    {ev.notes && (
                      <p className="text-xs text-slate-700">{ev.notes}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
