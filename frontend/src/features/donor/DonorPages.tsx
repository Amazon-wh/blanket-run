import { useTranslation } from 'react-i18next';
import { m, useReducedMotion } from 'framer-motion';
import { Journey, SectionTitle } from '../../components/Workflow';
import { Input } from '../../components/ui/surfaces';
import { Localized } from '../../locales/i18n';
import { ArrowLeft, ArrowRight, Check, Gift, ClipboardList, ChevronDown, Package, Truck, Camera, RotateCw, X } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DonationPhotos } from '../../components/DonationPhotos';
import type { PickupSelection } from './PickupLocationPicker';
import { prepareDonationPhoto } from './prepareDonationPhoto';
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

const PickupLocationPicker = lazy(() => import('./PickupLocationPicker').then((module) => ({ default: module.PickupLocationPicker })));
type DraftPhoto = { url: string; file: File; key?: string; failed?: boolean };

const donationSteps = ['Items and photos', 'How to hand it over', 'Review and send'] as const;

function itemName(itemType: ItemType) {
  return itemType === 'BLANKET' ? 'Blankets' : 'Jackets';
}

export function DonorOverviewPage() {
  const { t, i18n } = useTranslation();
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
  const [pickup, setPickup] = useState<PickupSelection | null>(null);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const previewUrls = useRef(new Set<string>());
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoKeys = photos.flatMap(({ key }) => key ? [key] : []);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);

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

  async function uploadPhotos(entries: DraftPhoto[]) {
    setUploadingPhoto(true);
    setError(null);
    try {
      for (const entry of entries) {
        setPhotos((previous) => previous.map((photo) => photo.url === entry.url ? { ...photo, failed: false } : photo));
        try {
          const file = await prepareDonationPhoto(entry.file);
          const upload = await requestDonationUploadUrl({ contentType: 'image/jpeg', fileSizeBytes: file.size }, ctx);
          await uploadFileToPresignedUrl(upload.uploadUrl, file, upload.requiredHeaders);
          setPhotos((previous) => previous.map((photo) => photo.url === entry.url ? { ...photo, key: upload.objectKey } : photo));
        } catch {
          setPhotos((previous) => previous.map((photo) => photo.url === entry.url ? { ...photo, failed: true } : photo));
        }
      }
    } finally {
      setUploadingPhoto(false);
    }
  }

  function handlePhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (uploadingPhoto || !files.length) return;
    if (files.length + photos.length > MAX_PHOTOS) {
      setError('You can attach up to five photos per donation.');
      return;
    }
    if (files.some((file) => !ALLOWED_IMAGE_TYPES.has(file.type) || !file.size || file.size > MAX_UPLOAD_BYTES)) {
      setError('Choose JPEG, PNG, or WebP photos up to 10 MB each.');
      return;
    }
    const entries = files.map((file) => {
      const url = URL.createObjectURL(file);
      previewUrls.current.add(url);
      return { file, url };
    });
    setPhotos((previous) => [...previous, ...entries]);
    void uploadPhotos(entries);
  }

  function removePhoto(url: string) {
    setPhotos((previous) => previous.filter((photo) => photo.url !== url));
    URL.revokeObjectURL(url);
    previewUrls.current.delete(url);
  }

  function goToStep(next: number) {
    moveFocus.current = true;
    setStep(next);
    setError(null);
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || uploadingPhoto) return;
    if (!photoKeys.length || photoKeys.length !== photos.length) {
      goToStep(0);
      setError('Upload at least one photo and retry or remove any failed photos.');
      return;
    }
    if (step > 0 && fulfilmentMethod === 'PICKUP' && !pickup) {
      goToStep(1);
      setError('Confirm the pickup spot before continuing.');
      return;
    }
    if (step < 2) {
      goToStep(step + 1);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const created = await createDonation(
        {
          items,
          fulfilmentMethod,
          pickupLocation: fulfilmentMethod === 'PICKUP' ? pickup?.location : undefined,
          pickupLabel: fulfilmentMethod === 'PICKUP' ? pickup?.label.trim() || undefined : undefined,
          photoKeys,
          photoOverviewLanguage: i18n.language === 'hi' ? 'hi' : 'en',
          notes: notes.trim() || undefined,
        },
        ctx,
      );
      moveFocus.current = true;
      setCreatedId(created.donationId);
      setNotes('');
      previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
      previewUrls.current.clear();
      setPhotos([]);
      setPickup(null);
      setFulfilmentMethod('DROPOFF');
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
    <section className="paper-panel mx-auto max-w-3xl overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-accent/20 p-4 sm:p-6">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary"><Gift className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <h1 className="font-display text-2xl leading-tight font-semibold sm:text-3xl">{t('Give blankets or jackets')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('Tell us what you can give and how you want to hand it over.')}</p>
          </div>
        </div>
        <Button asChild variant="outline"><Link to="/donor/donations"><ClipboardList aria-hidden /> {t('My donations')}</Link></Button>
      </header>
      {createdId ? (
        <div className="space-y-4 p-4 sm:p-6">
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
          <Journey steps={donationSteps} current={step} variant="wizard" />
          <m.div key={step} initial={reduced ? false : { opacity: 0.8, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="space-y-4 p-4 sm:p-6">
            <h2 ref={stepHeading} tabIndex={-1} className="text-xl font-semibold sm:text-2xl">{t(donationSteps[step])}</h2>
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
              <Button type="button" variant="outline" disabled={items.length >= 20} onClick={addItemRow}>{t('Add another item')}</Button>
              <fieldset className="space-y-3 rounded-2xl bg-mint/60 p-4">
                <legend className="px-1 font-display text-lg font-semibold">{t('Donation photos')}</legend>
                <p id="photo-help" className="text-sm text-muted-foreground">{t('Add at least one clear photo of the items. Up to 5 photos, 10 MB each.')}</p>
                {!!photos.length && <ul className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3">
                  {photos.map((photo, index) => <li key={photo.url} className="min-w-0 space-y-1 rounded-xl bg-card p-2">
                    <img src={photo.url} alt={t('Donation photo {{number}}', { number: index + 1 })} className="aspect-square w-full rounded-lg object-cover" />
                    <p className="text-xs" role="status">{t(photo.key ? 'Photo attached' : photo.failed ? 'Upload failed' : 'Uploading photo…')}</p>
                    <div className="flex flex-wrap gap-1">
                      {photo.failed && <Button type="button" iconOnly variant="outline" aria-label={t('Retry photo {{number}}', { number: index + 1 })}
                        disabled={uploadingPhoto} onClick={() => void uploadPhotos([photo])}><RotateCw aria-hidden /></Button>}
                      <Button type="button" iconOnly variant="ghost" aria-label={t('Remove photo {{number}}', { number: index + 1 })}
                        disabled={uploadingPhoto} onClick={() => removePhoto(photo.url)}><X aria-hidden /></Button>
                    </div>
                  </li>)}
                </ul>}
                <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-primary/45 bg-card px-3 py-2 text-sm font-bold text-primary hover:bg-mint/40 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring has-disabled:cursor-default has-disabled:opacity-60">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint"><Camera className="size-4" aria-hidden /></span>
                  {t('Add photos')}
                  <input type="file" className="sr-only" multiple aria-describedby="photo-help" accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoSelect} disabled={uploadingPhoto || photos.length >= MAX_PHOTOS} />
                </label>
              </fieldset>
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
              {fulfilmentMethod === 'PICKUP' && <Suspense fallback={<p role="status">{t('Loading map…')}</p>}>
                <PickupLocationPicker value={pickup} onChange={setPickup} useMock={useMock} />
              </Suspense>}
            </>}
            {step === 2 && <>
              <div className="divide-y divide-border rounded-xl border border-border bg-background/65 px-3 sm:px-4">
                <div className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <ul className="space-y-1 text-sm font-semibold">
                    {items.map((item, index) => <li key={index}>{item.quantity} × {t(itemName(item.itemType))} · {t(item.condition)}</li>)}
                  </ul>
                  <Button type="button" variant="ghost" disabled={submitting} onClick={() => goToStep(0)}>{t('Edit items and photos')}</Button>
                </div>
                <div className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-semibold">{t(fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop off at a centre')}</p>
                    {fulfilmentMethod === 'PICKUP' && pickup && <p>{pickup.label || t('Pickup spot confirmed')}</p>}
                  </div>
                  <Button type="button" variant="ghost" disabled={submitting} onClick={() => goToStep(1)}>{t('Edit handover')}</Button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {photos.map(({ url }, index) => <img key={url} src={url} className="aspect-square w-full rounded-xl object-cover"
                  alt={t('Donation photo {{number}}', { number: index + 1 })} />)}
              </div>
              <label className="grid gap-1 text-sm font-bold">{t('Notes for the centre (optional)')}
                <textarea rows={3} className="w-full rounded-xl border bg-card px-3 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} />
              </label>
            </>}
            {error && <p role="alert" className="rounded-xl bg-clay p-3 text-sm">{t(error)}</p>}
          </m.div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border bg-background/65 p-4 sm:px-6">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <Camera className="size-4 shrink-0 text-primary" aria-hidden /> {t('Photos attached')} <span className="tabular-nums text-primary">{photoKeys.length}/{MAX_PHOTOS}</span>
            </p>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {step > 0 && <Button type="button" variant="ghost" disabled={submitting || uploadingPhoto} onClick={() => goToStep(step - 1)}><ArrowLeft aria-hidden /> {t('Back')}</Button>}
              <Button type="submit" className="flex-1 sm:flex-none" disabled={submitting || uploadingPhoto}>{t(step < 2 ? 'Continue' : submitting ? 'Sending donation…' : 'Send donation')} <ArrowRight aria-hidden /></Button>
            </div>
          </div>
        </form>
      )}
      <details className="group px-4 py-2 sm:px-6">
        <summary className="flex min-h-11 list-none items-center justify-between gap-2 font-display font-semibold">
          {t('Recent donations')} <ChevronDown className="size-4 shrink-0 text-primary group-open:rotate-180" aria-hidden />
        </summary>
        {loadingList ? <p role="status" className="mt-3 text-sm">{t('Loading donations…')}</p> :
          recentDonations.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t('Your donations will appear here.')}</p> :
          <ul className="mt-2 divide-y divide-border">{recentDonations.slice(0, 3).map((entry) => (
            <li key={entry.donationId}><Link className="action-row" to={`/donor/donations/${entry.donationId}`}>
              <span className="font-bold">{entry.items.map((item) => `${item.quantity} × ${t(itemName(item.itemType))}`).join(' · ')}</span><StatusBadge value={entry.status} />
            </Link></li>
          ))}</ul>}
      </details>
      {useMock && <div className="px-4 pb-4 sm:px-6">
        <DataModeBanner useMock={useMock} onResetMock={() => { mockStore.reset(); void loadDonations(); }} />
      </div>}
    </section>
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
                  {donation.pickupLabel && <span className="block">{donation.pickupLabel}</span>}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Collection centre</dt>
                <dd className="font-medium text-foreground">
                  {donation.centerId || 'Centre to be confirmed'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Submitted</dt>
                <dd className="font-medium text-foreground">
                  {new Date(donation.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>
            <DonationPhotos donation={donation} useMock={useMock} />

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
