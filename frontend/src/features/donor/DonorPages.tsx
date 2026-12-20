import { useTranslation } from 'react-i18next';
import { m, useReducedMotion } from 'framer-motion';
import { Journey, SectionTitle } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { Input } from '../../components/ui/surfaces';
import { Localized } from '../../locales/i18n';
import { ArrowLeft, ArrowRight, Check, Gift, ClipboardList, Package, Truck } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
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

const donationSteps = ['What you’re giving', 'How to hand it over', 'Review and send'] as const;

function itemName(itemType: ItemType) {
  return itemType === 'BLANKET' ? 'Blankets' : 'Jackets';
}

export function DonorOverviewPage() {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const [createdId, setCreatedId] = useState<string>();
  useEffect(() => {
    if (moveFocus.current) stepHeading.current?.focus();
  }, [step, createdId]);

  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);

  const [items, setItems] = useState<DonationItem[]>([
    { itemType: 'BLANKET', quantity: 10, condition: 'GOOD' },
  ]);
  const [fulfilmentMethod, setFulfilmentMethod] =
    useState<FulfilmentMethod>('DROPOFF');
  const [latitude, setLatitude] = useState(useMock ? '25.5941' : '');
  const [longitude, setLongitude] = useState(useMock ? '85.1376' : '');
  const [notes, setNotes] = useState('');
  const [photoKeys, setPhotoKeys] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [recentDonations, setRecentDonations] = useState<Donation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);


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
    setUploadStatus('Getting the upload ready…');

    try {
      const uploadMeta = await requestDonationUploadUrl(
        {
          contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
          fileSizeBytes: file.size,
        },
        ctx,
      );
      setUploadStatus('Uploading photo…');
      await uploadFileToPresignedUrl(
        uploadMeta.uploadUrl,
        file,
        uploadMeta.requiredHeaders,
      );
      setPhotoKeys((prev) => [...prev, uploadMeta.objectKey]);
      setUploadStatus('Photo attached');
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

  function goToStep(next: number) {
    moveFocus.current = true;
    setStep(next);
    setError(null);
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (step < 2) {
      goToStep(step + 1);
      return;
    }
    if (submitting || uploadingPhoto) return;
    setError(null);
    let pickupLocation;
    if (fulfilmentMethod === 'PICKUP') {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        goToStep(1);
        setError('Enter valid pickup coordinates.');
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
      moveFocus.current = true;
      setCreatedId(created.donationId);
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
    <div className="space-y-5">
      <PageIntro title="Give blankets or jackets" description="Tell us what you can give and how you want to hand it over." icon={Gift}
        action={<Button asChild variant="outline"><Link to="/donor/donations"><ClipboardList aria-hidden /> <Localized text="My donations" /></Link></Button>} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.4fr)]">
        <div className={`paper-panel bg-accent/20 p-4 sm:p-6 ${createdId ? 'lg:col-span-2' : ''}`}>
          {createdId ? (
            <div className="space-y-4">
              <span className="grid size-12 place-items-center rounded-full bg-mint"><Check aria-hidden /></span>
              <h2 ref={stepHeading} tabIndex={-1} className="text-3xl font-semibold"><Localized text="Donation sent" /></h2>
              <p className="text-muted-foreground"><Localized text="Open your donation to see what happens next." /></p>
              <div className="flex flex-wrap gap-2">
                <Button asChild><Link to={`/donor/donations/${createdId}`}><Localized text="View donation" /> <ArrowRight aria-hidden /></Link></Button>
                <Button type="button" variant="outline" onClick={() => {
                  setItems([{ itemType: 'BLANKET', quantity: 1, condition: 'GOOD' }]);
                  setCreatedId(undefined);
                  goToStep(0);
                }}><Localized text="Give again" /></Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(event) => void handleSubmit(event)}>
              <Journey steps={donationSteps} current={step} />
              <m.div key={step} initial={reduced ? false : { opacity: 0.8, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-4 py-5">
                <h2 ref={stepHeading} tabIndex={-1} className="text-2xl font-semibold">{t(donationSteps[step])}</h2>
                {step === 0 && <>
                  <div className="space-y-3">
                    {items.map((item, idx) => (
                      <div key={idx} className="grid gap-3 rounded-2xl bg-muted/60 p-3 sm:grid-cols-[1.15fr_0.75fr_1fr_auto] sm:items-end">
                        <label className="grid gap-1 text-sm font-bold">{t('Item')}
                          <select className="w-full rounded-xl border bg-card px-2" value={item.itemType} onChange={(event) => updateItemRow(idx, { itemType: event.target.value as ItemType })}>
                            <option value="BLANKET">{t('Blankets')}</option><option value="JACKET">{t('Jackets')}</option>
                          </select>
                        </label>
                        <label className="grid gap-1 text-sm font-bold">{t('Quantity')}
                          <Input type="number" min={1} max={1000} value={item.quantity || ''} required onChange={(event) => updateItemRow(idx, { quantity: Number(event.target.value) })} />
                        </label>
                        <label className="grid gap-1 text-sm font-bold">{t('Condition')}
                          <select className="w-full rounded-xl border bg-card px-2" value={item.condition} onChange={(event) => updateItemRow(idx, { condition: event.target.value as ItemCondition })}>
                            <option value="NEW">{t('New')}</option><option value="GOOD">{t('Good')}</option><option value="FAIR">{t('Usable')}</option>
                          </select>
                        </label>
                        {items.length > 1 && <Button type="button" variant="ghost" aria-label={t('Remove item number', { number: idx + 1 })} onClick={() => removeItemRow(idx)}>{t('Remove')}</Button>}
                      </div>
                    ))}
                  </div>
                  <Button type="button" variant="outline" onClick={addItemRow}>{t('Add another item')}</Button>
                </>}
                {step === 1 && <>
                  <fieldset className="grid gap-3 sm:grid-cols-2">
                    <legend className="sr-only">{t('How to hand it over')}</legend>
                    {([{ value: 'DROPOFF', icon: Package, label: 'Drop off at a centre' }, { value: 'PICKUP', icon: Truck, label: 'Ask for pickup' }] as const).map(({ value, icon: Icon, label }) => (
                      <label key={value} className="flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border border-border p-3 font-bold has-checked:border-primary has-checked:bg-mint">
                        <input type="radio" name="handover" checked={fulfilmentMethod === value} onChange={() => setFulfilmentMethod(value)} />
                        <Icon className="size-5" aria-hidden /> {t(label)}
                      </label>
                    ))}
                  </fieldset>
                  {fulfilmentMethod === 'PICKUP' && <fieldset className="grid gap-3 rounded-2xl bg-sky p-4 sm:grid-cols-2">
                    <legend className="sr-only">{t('Pickup location')}</legend>
                    <p className="text-sm sm:col-span-2">{t('Enter the coordinates where a volunteer can collect your donation.')}</p>
                    <label className="grid gap-1 text-sm font-bold">{t('Latitude')}<Input required type="number" step="any" min={-90} max={90} value={latitude} onChange={(event) => setLatitude(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm font-bold">{t('Longitude')}<Input required type="number" step="any" min={-180} max={180} value={longitude} onChange={(event) => setLongitude(event.target.value)} /></label>
                  </fieldset>}
                </>}
                {step === 2 && <>
                  <div className="space-y-2 rounded-2xl bg-mint/65 p-4">
                    <p className="font-bold">{items.map((item) => `${item.quantity} × ${t(itemName(item.itemType))}`).join(' · ')}</p>
                    <p>{t(fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop off at a centre')}{fulfilmentMethod === 'PICKUP' ? ` · ${latitude}, ${longitude}` : ''}</p>
                  </div>
                  <label className="grid gap-1 text-sm font-bold">{t('Photos (optional)')}
                    <Input type="file" aria-describedby="photo-help" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoSelect} disabled={submitting || uploadingPhoto || photoKeys.length >= MAX_PHOTOS} />
                  </label>
                  <p id="photo-help" className="text-sm text-muted-foreground">{t('Up to 5 photos, 10 MB each. JPEG, PNG, or WebP.')}</p>
                  {uploadStatus && <p role="status" className="text-sm">{t(uploadStatus)} · {photoKeys.length}/{MAX_PHOTOS}</p>}
                  <label className="grid gap-1 text-sm font-bold">{t('Notes for the centre (optional)')}
                    <textarea rows={3} className="w-full rounded-xl border bg-card px-3 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} />
                  </label>
                </>}
                {error && <p role="alert" className="rounded-xl bg-clay p-3 text-sm">{t(error)}</p>}
              </m.div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                {step > 0 && <Button type="button" variant="ghost" disabled={submitting || uploadingPhoto} onClick={() => goToStep(step - 1)}><ArrowLeft aria-hidden /> {t('Back')}</Button>}
                <Button type="submit" className="w-full sm:w-auto" disabled={submitting || uploadingPhoto}>{t(step < 2 ? 'Continue' : submitting ? 'Sending donation…' : 'Send donation')} <ArrowRight aria-hidden /></Button>
              </div>
            </form>
          )}
        </div>
        {!createdId && (
          <aside>
            <WorkflowSticker variant="packing" title="Your packing label" icon={Package}>
              <dl className="divide-y divide-foreground/15 border-t border-dashed border-foreground/30 text-sm">
                {(['BLANKET', 'JACKET'] as const).map((type) => (
                  <div key={type} className="flex justify-between gap-3 py-2">
                    <dt>{t(itemName(type))}</dt>
                    <dd className="font-extrabold tabular-nums">{items.reduce((total, item) => total + (item.itemType === type ? item.quantity : 0), 0)}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 py-2">
                  <dt>{t('Handover')}</dt>
                  <dd className="text-end font-bold">{t(fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off')}</dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt>{t('Photos attached')}</dt>
                  <dd className="font-extrabold tabular-nums">{photoKeys.length}</dd>
                </div>
              </dl>
            </WorkflowSticker>
          </aside>
        )}
      </div>
      <section className="paper-panel p-4">
        <SectionTitle title="Recent donations" description="Open a donation to check its pickup or drop-off instructions." />
        {loadingList ? <p role="status" className="mt-3 text-sm">{t('Loading donations…')}</p> :
          recentDonations.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t('Your donations will appear here.')}</p> :
          <ul className="mt-2 divide-y divide-border">{recentDonations.slice(0, 3).map((entry) => (
            <li key={entry.donationId}><Link className="action-row" to={`/donor/donations/${entry.donationId}`}>
              <span className="font-bold">{entry.items.map((item) => `${item.quantity} × ${t(itemName(item.itemType))}`).join(' · ')}</span><StatusBadge value={entry.status} />
            </Link></li>
          ))}</ul>}
      </section>
      <DataModeBanner useMock={useMock} onResetMock={() => { mockStore.reset(); void loadDonations(); }} />
    </div>
  );
}

export function DonorDonationsPage() {
  const { t } = useTranslation();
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

      <PageIntro title="My donations" description="Open a donation to check its handover instructions and see when the centre has checked your items." icon={ClipboardList} action={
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

      <section aria-label={t('Donation history')} className="paper-panel overflow-hidden">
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
                    <p className="font-bold">{donation.items.map((item) => `${item.quantity} × ${t(itemName(item.itemType))}`).join(', ')}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t(donation.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off')} · {new Date(donation.updatedAt).toLocaleDateString()}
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
  const { t } = useTranslation();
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
        <div className="paper-panel p-6 text-sm text-muted-foreground">
          Loading donation {id}...
        </div>
      ) : error || !donation ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error || 'Donation not found.'}
        </div>
      ) : (
        <>
          <PageIntro title="Donation details" description="Check the latest update and see what you gave." icon={Gift} />
          <div className="work-grid">
          <div className="space-y-4">
          <section className="sticker-surface bg-mint p-5">
            <SectionTitle title="What happens next?" action={<StatusBadge value={donation.status} />} />
            <p className="mt-2">{t(nextDonationStep(donation))}</p>
          </section>
          <section className="paper-panel space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-sm">{donation.donationId}</h2>
              <StatusBadge value={donation.status} />
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Handover</dt>
                <dd className="font-medium text-foreground">
                  {t(donation.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off')}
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
          </div>
          <section className="paper-panel p-5 work-rail">
            <SectionTitle title="Donation timeline" />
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

function nextDonationStep(donation: Donation): string {
  switch (donation.status) {
    case 'CREATED':
      return donation.fulfilmentMethod === 'PICKUP' ? 'Wait for a pickup update.' : 'Take your donation to the collection centre once it is confirmed.';
    case 'PICKUP_SCHEDULED':
      return 'Have the supplies ready for the volunteer to collect.';
    case 'COLLECTED':
    case 'DROPPED_OFF':
      return 'The collection centre will check your supplies.';
    case 'VERIFIED':
      return 'The centre will add the accepted supplies to stock.';
    case 'ADDED_TO_INVENTORY':
      return 'Your supplies are ready to be sent to a shelter.';
    case 'REJECTED':
      return 'Check the timeline for any notes from the centre.';
  }
}
