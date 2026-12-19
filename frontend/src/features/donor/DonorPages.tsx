import { Localized } from '../../locales/i18n';
import { Gift, ClipboardList } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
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

      <PageIntro title="Give blankets or jackets" description="Tell us what you can give and how you want to hand it over." icon={Gift} action={
        <Button asChild variant="outline"><Link
          to="/donor/donations"
        >
          <Localized text="My donations" />
        </Link></Button>
      } />

      <div className="grid gap-6 lg:grid-cols-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-3 rounded-2xl border border-border bg-card p-6 shadow-sm space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-foreground">
              What are you giving?
            </h2>
            <Button variant="outline"
              type="button"
              onClick={addItemRow}
              className="rounded-md border border-input px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50"
            >
              + Add Item
            </Button>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_minmax(0,1fr)_auto] gap-3 rounded-lg border border-slate-200 bg-muted/50 p-3 items-end"
              >
                <div>
                  <label htmlFor={`donation-item-type-${idx}`} className="block text-xs font-medium text-foreground">
                    Item Type
                  </label>
                  <select id={`donation-item-type-${idx}`}
                    value={item.itemType}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        itemType: e.target.value as ItemType,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-input bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="BLANKET"><Localized text="Blanket" /></option>
                    <option value="JACKET"><Localized text="Jacket" /></option>
                  </select>
                </div>

                <div>
                  <label htmlFor={`donation-quantity-${idx}`} className="block text-xs font-medium text-foreground">
                    <Localized text="Quantity" />
                  </label>
                  <input id={`donation-quantity-${idx}`}
                    type="number"
                    min={1}
                    max={1000}
                    value={item.quantity}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-input bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor={`donation-condition-${idx}`} className="block text-xs font-medium text-foreground">
                    <Localized text="Condition" />
                  </label>
                  <select id={`donation-condition-${idx}`}
                    value={item.condition}
                    onChange={(e) =>
                      updateItemRow(idx, {
                        condition: e.target.value as ItemCondition,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-input bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="NEW">New</option>
                    <option value="GOOD">Good (Clean)</option>
                    <option value="FAIR">Fair (Usable)</option>
                  </select>
                </div>

                <div className="flex justify-end">
                  {items.length > 1 && (
                    <Button variant="outline"
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="text-xs font-medium text-rose-600 hover:text-rose-800 min-w-11 px-1 py-1.5"
                      aria-label={`Remove item ${idx + 1}`}
                    >
                      ✕
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <div>
              <label htmlFor="donation-method" className="block text-xs font-medium text-foreground">
                How will you hand it over?
              </label>
              <select id="donation-method"
                value={fulfilmentMethod}
                onChange={(e) =>
                  setFulfilmentMethod(e.target.value as FulfilmentMethod)
                }
                className="mt-1 w-full rounded-lg border border-input bg-white px-3 py-2 text-sm"
              >
                <option value="DROPOFF">Drop off at Collection Centre</option>
                <option value="PICKUP">Request Volunteer Pickup</option>
              </select>
            </div>

            <div>
              <label htmlFor="donation-photo" className="block text-xs font-medium text-foreground">
                Photos (optional)
              </label>
              <input id="donation-photo"
                aria-describedby="donation-photo-help"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoSelect}
                disabled={uploadingPhoto || photoKeys.length >= MAX_PHOTOS}
                className="mt-1 block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-slate-200 disabled:opacity-60"
              />
              <p id="donation-photo-help" className="mt-1 text-xs text-muted-foreground">Up to 5 photos, 10 MB each. JPEG, PNG, or WebP.</p>
              {uploadStatus && (
                <p role="status" className="mt-1 text-xs text-muted-foreground">{uploadStatus}</p>
              )}
              {photoKeys.length > 0 && (
                <p className="mt-1 text-xs text-emerald-700 font-medium">
                  {photoKeys.length}/{MAX_PHOTOS} photo(s) attached
                </p>
              )}
            </div>
          </div>

          {fulfilmentMethod === 'PICKUP' && (
            <div className="grid gap-4 sm:grid-cols-2 rounded-lg border border-slate-200 bg-muted/50 p-3">
              <div>
                <label htmlFor="donation-latitude" className="block text-xs font-medium text-foreground">
                  Pickup Latitude
                </label>
                <input id="donation-latitude"
                  type="text"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-white px-3 py-1.5 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="donation-longitude" className="block text-xs font-medium text-foreground">
                  Pickup Longitude
                </label>
                <input id="donation-longitude"
                  type="text"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-input bg-white px-3 py-1.5 text-sm font-mono"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="donation-notes" className="block text-xs font-medium text-foreground">
              Notes for Collection Centre
            </label>
            <textarea id="donation-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Packed in 2 labelled bags, clean fleece blankets"
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          {successMessage && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {successMessage}
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting || uploadingPhoto}
            className="w-full sm:w-auto rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Send donation'}
          </Button>
        </form>

        <section className="lg:col-span-2 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-foreground">
              Recent donations
            </h2>
            <span className="text-xs text-muted-foreground">
              {recentDonations.length} total
            </span>
          </div>

          {loadingList ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading donations...</p>
          ) : recentDonations.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              No donations yet. Submit your first batch on the left.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {recentDonations.slice(0, 5).map((donation) => (
                <li
                  key={donation.donationId}
                  className="rounded-lg border border-slate-200 p-3 hover:border-input"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 gap-2">
                    <Link
                      to={`/donor/donations/${donation.donationId}`}
                      className="text-xs font-mono font-semibold text-foreground hover:underline"
                    >
                      {donation.donationId}
                    </Link>
                    <StatusBadge value={donation.status} />
                  </div>
                  <p className="mt-1.5 text-xs text-foreground">
                    {donation.items
                      .map(
                        (i) =>
                          `${i.quantity}× ${i.itemType.toLowerCase()} (${i.condition.toLowerCase()})`,
                      )
                      .join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {donation.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off'} ·{' '}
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

      <PageIntro title="My donations" description="See where your donations are and what happens next." icon={ClipboardList} action={
        <Button asChild variant="outline"><Link
          to="/donor"
        >
          <Localized text="Give supplies" />
        </Link></Button>
      } />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <section aria-label="Donation history" className="rounded-2xl border border-border bg-card shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">Loading donations...</p>
        ) : donations.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            You have not submitted any donations yet.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {donations.map((donation) => (
              <li key={donation.donationId}>
                <Link to={`/donor/donations/${donation.donationId}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 transition-colors hover:bg-muted focus-visible:outline-offset-[-3px] sm:px-5">
                  <div className="min-w-0">
                    <p className="font-bold">{donation.items.map((item) => `${item.quantity} × ${item.itemType.toLowerCase()}`).join(', ')}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {donation.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off'} · {new Date(donation.updatedAt).toLocaleDateString()}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{donation.donationId}</p>
                  </div>
                  <StatusBadge value={donation.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/donor/donations"
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          ← Back to My Donations
        </Link>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Loading donation {id}...
        </div>
      ) : error || !donation ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error || 'Donation not found.'}
        </div>
      ) : (
        <>
          <PageIntro title="Donation details" description="Check the latest update and see what you gave." icon={Gift} />
          <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-border bg-card p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-sm">{donation.donationId}</h2>
              <StatusBadge value={donation.status} />
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Handover</dt>
                <dd className="font-medium text-foreground">
                  {donation.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Collection centre</dt>
                <dd className="font-medium text-foreground">
                  {donation.centerId || 'Centre to be confirmed'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Photos Attached</dt>
                <dd className="font-medium text-foreground">
                  {donation.photoKeys?.length ?? 0}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Submitted</dt>
                <dd className="font-medium text-foreground">
                  {new Date(donation.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Submitted Items
              </h2>
              <ul className="mt-2 space-y-1.5 text-sm">
                {donation.items.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-1.5"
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
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-1.5 text-emerald-900"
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
              <p className="text-xs text-muted-foreground border-t border-slate-100 pt-3">
                <span className="font-semibold">Notes:</span> {donation.notes}
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <h2 className="text-lg font-bold text-foreground">
              Donation timeline
            </h2>
            {!donation.events || donation.events.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No updates yet.
              </p>
            ) : (
              <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
                {donation.events.map((ev) => (
                  <li key={ev.eventId} className="relative space-y-1 before:absolute before:-left-[21px] before:top-2 before:size-2.5 before:rounded-full before:bg-primary">
                    <div className="flex items-center gap-2">
                      <StatusBadge value={ev.status} />
                      <span className="text-xs text-muted-foreground">
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>
                    </div>
                    {ev.notes && (
                      <p className="text-xs text-foreground">{ev.notes}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
          </div>
        </>
      )}
    </div>
  );
}
