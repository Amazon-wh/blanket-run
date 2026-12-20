import { useTranslation } from 'react-i18next';
import { m, useReducedMotion } from 'framer-motion';
import { Journey, SectionTitle } from '../../components/Workflow';
import { Input } from '../../components/ui/surfaces';
import { Localized } from '../../locales/i18n';
import { ArrowLeft, ArrowRight, Check, Gift, ClipboardList, ChevronDown, Package, Truck, Camera, Pencil, Plus, X } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Dialog } from '../../components/ui/dialog';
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
type DraftItem = DonationItem & { id: string; photos: DraftPhoto[] };
const MAX_ITEMS = 20;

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

  const [items, setItems] = useState<DraftItem[]>([]);
  const [editor, setEditor] = useState<DraftItem>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorError, setEditorError] = useState('');
  const savingItem = useRef(false);
  const [fulfilmentMethod, setFulfilmentMethod] =
    useState<FulfilmentMethod>('DROPOFF');
  const [pickup, setPickup] = useState<PickupSelection | null>(null);
  const [notes, setNotes] = useState('');
  const photos = items.flatMap((item) => item.photos);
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

  function openItem(item?: DraftItem) {
    setEditor(item ?? { id: crypto.randomUUID(), itemType: 'BLANKET', quantity: 1, condition: 'GOOD', photos: [] });
    setEditorError('');
    setEditorOpen(true);
  }

  function releasePhoto(url: string) {
    URL.revokeObjectURL(url);
    previewUrls.current.delete(url);
  }

  const savedItem = items.find(({ id }) => id === editor?.id);
  const photoAllowance = MAX_PHOTOS - photos.length + (savedItem?.photos.length ?? 0);

  function closeEditor() {
    editor?.photos.forEach(({ url }) => {
      if (!savedItem?.photos.some((photo) => photo.url === url)) releasePhoto(url);
    });
    setEditorOpen(false);
  }

  function handlePhotoSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!editor || savingItem.current || !files.length) return;
    if (files.length + editor.photos.length > photoAllowance) {
      setEditorError('You can attach up to five photos per donation.');
      return;
    }
    if (files.some((file) => !ALLOWED_IMAGE_TYPES.has(file.type) || !file.size || file.size > MAX_UPLOAD_BYTES)) {
      setEditorError('Choose JPEG, PNG, or WebP photos up to 10 MB each.');
      return;
    }
    setEditorError('');
    const entries = files.map((file) => {
      const url = URL.createObjectURL(file);
      previewUrls.current.add(url);
      return { file, url };
    });
    setEditor({ ...editor, photos: [...editor.photos, ...entries] });
  }

  function removeDraftPhoto(url: string) {
    if (!editor) return;
    if (!savedItem?.photos.some((photo) => photo.url === url)) releasePhoto(url);
    setEditor({ ...editor, photos: editor.photos.filter((photo) => photo.url !== url) });
    setEditorError('');
  }

  async function saveItem(event: FormEvent) {
    event.preventDefault();
    if (!editor || savingItem.current) return;
    savingItem.current = true;
    setUploadingPhoto(true);
    setEditorError('');
    try {
      const uploaded: DraftPhoto[] = [];
      for (const photo of editor.photos) {
        if (photo.key) {
          uploaded.push(photo);
          continue;
        }
        try {
          const file = await prepareDonationPhoto(photo.file);
          const upload = await requestDonationUploadUrl({ contentType: 'image/jpeg', fileSizeBytes: file.size }, ctx);
          await uploadFileToPresignedUrl(upload.uploadUrl, file, upload.requiredHeaders);
          uploaded.push({ ...photo, key: upload.objectKey, failed: false });
        } catch {
          uploaded.push({ ...photo, failed: true });
        }
      }
      const updated = { ...editor, photos: uploaded };
      setEditor(updated);
      if (uploaded.some(({ failed }) => failed)) {
        setEditorError('Some photos could not be uploaded. Retry or remove them.');
        return;
      }
      savedItem?.photos.forEach(({ url }) => {
        if (!uploaded.some((photo) => photo.url === url)) releasePhoto(url);
      });
      setItems((current) => savedItem ? current.map((item) => item.id === updated.id ? updated : item) : [...current, updated]);
      setError(null);
      setEditorOpen(false);
    } finally {
      savingItem.current = false;
      setUploadingPhoto(false);
    }
  }

  function goToStep(next: number) {
    moveFocus.current = true;
    setStep(next);
    setError(null);
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || uploadingPhoto || editorOpen) return;
    if (!items.length) {
      goToStep(0);
      setError('Add at least one item before continuing.');
      return;
    }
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
          items: items.map(({ itemType, quantity, condition }) => ({ itemType, quantity, condition })),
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
      setItems([]);
      setEditor(undefined);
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
              setItems([]);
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
              {items.length > 0 ? <ul className="space-y-3">
                {items.map((item, index) => (
                  <li key={item.id} className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">{item.quantity} × {t(itemName(item.itemType))}</p>
                        <p className="text-sm text-muted-foreground">{t(item.condition)}</p>
                      </div>
                      <div className="flex gap-1">
                        <Button type="button" variant="ghost" aria-label={t('Edit item {{number}}', { number: index + 1 })} onClick={() => openItem(item)}><Pencil aria-hidden />{t('Edit')}</Button>
                        <Button type="button" variant="ghost" aria-label={t('Remove item number', { number: index + 1 })} onClick={() => {
                          item.photos.forEach(({ url }) => releasePhoto(url));
                          setItems((current) => current.filter(({ id }) => id !== item.id));
                        }}>{t('Remove')}</Button>
                      </div>
                    </div>
                    {item.photos.length > 0 && <div className="flex flex-wrap gap-2">
                      {item.photos.map(({ url }, photoIndex) => <img key={url} src={url} className="size-14 rounded-lg object-cover"
                        alt={t('Donation photo {{number}}', { number: photoIndex + 1 })} />)}
                    </div>}
                  </li>
                ))}
              </ul> : (
                <div className="grid justify-items-center gap-3 rounded-2xl border border-dashed border-primary/30 bg-muted/30 px-5 py-9 text-center sm:py-12">
                  <span className="grid size-14 place-items-center rounded-2xl bg-mint text-primary">
                    <Package className="size-7" aria-hidden />
                  </span>
                  <div className="space-y-1">
                    <h3 className="font-display text-xl font-semibold">{t('No items added yet')}</h3>
                    <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                      {t('Have blankets or jackets to spare? Add your first item and a clear photo so the collection centre knows what to expect.')}
                    </p>
                  </div>
                </div>
              )}
              <Button type="button" className="min-h-12! min-w-36 gap-2! px-5!" disabled={items.length >= MAX_ITEMS} onClick={() => openItem()}>
                <Plus aria-hidden /> {t('Add item')}
              </Button>
              <p className="text-sm text-muted-foreground">{t('Add at least one clear photo of the items. Up to 5 photos, 10 MB each.')}</p>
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
      {editor && <Dialog open={editorOpen} onClose={closeEditor} busy={uploadingPhoto}
        title={t(savedItem ? 'Edit item' : 'Add item')} description={t('Choose what you are donating and attach photos of this item.')}
        initialFocusSelector="[data-donation-item-type]">
        <form onSubmit={(event) => void saveItem(event)} className="space-y-4">
          <fieldset disabled={uploadingPhoto} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-bold sm:col-span-2">{t('Item')}
              <select data-donation-item-type value={editor.itemType} onChange={(event) => setEditor({ ...editor, itemType: event.target.value as ItemType })}>
                <option value="BLANKET">{t('Blankets')}</option><option value="JACKET">{t('Jackets')}</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-bold">{t('Quantity')}
              <Input type="number" min={1} max={1000} required value={editor.quantity || ''} onChange={(event) => setEditor({ ...editor, quantity: Number(event.target.value) })} />
            </label>
            <label className="grid gap-1 text-sm font-bold">{t('Condition')}
              <select value={editor.condition} onChange={(event) => setEditor({ ...editor, condition: event.target.value as ItemCondition })}>
                <option value="NEW">{t('New')}</option><option value="GOOD">{t('Good')}</option><option value="FAIR">{t('Usable')}</option>
              </select>
            </label>
          </fieldset>
          <fieldset disabled={uploadingPhoto} className="space-y-3 rounded-xl border border-border p-3">
            <legend className="px-1 text-sm font-bold">{t('Donation photos')}</legend>
            {editor.photos.length > 0 && <ul className="grid grid-cols-2 gap-2 min-[440px]:grid-cols-3">
              {editor.photos.map((photo, index) => <li key={photo.url} className="space-y-1 rounded-lg bg-muted/50 p-2">
                <img src={photo.url} alt={t('Donation photo {{number}}', { number: index + 1 })} className="aspect-square w-full rounded-md object-cover" />
                <div className="flex flex-wrap items-center justify-between gap-1">
                  {photo.failed && <span className="text-xs text-destructive">{t('Upload failed')}</span>}
                  <Button type="button" variant="ghost" iconOnly aria-label={t('Remove photo {{number}}', { number: index + 1 })}
                    onClick={() => removeDraftPhoto(photo.url)}><X aria-hidden /></Button>
                </div>
              </li>)}
            </ul>}
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/45 px-3 py-2 text-sm font-bold text-primary hover:bg-mint/40 has-[:focus-visible]:outline-2 has-disabled:opacity-60">
              <Camera className="size-4" aria-hidden /> {t('Add photos')}
              <input type="file" multiple className="sr-only" aria-describedby="item-photo-limit" accept="image/jpeg,image/png,image/webp"
                disabled={editor.photos.length >= photoAllowance} onChange={handlePhotoSelect} />
            </label>
            <p id="item-photo-limit" className="text-xs text-muted-foreground">{t('Photos attached')} {MAX_PHOTOS - photoAllowance + editor.photos.length}/{MAX_PHOTOS}</p>
          </fieldset>
          {editorError && <p role="alert" className="text-sm text-destructive">{t(editorError)}</p>}
          {uploadingPhoto && <p role="status" className="text-sm">{t('Uploading photo…')}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={uploadingPhoto} onClick={closeEditor}>{t('Cancel')}</Button>
            <Button type="submit" disabled={uploadingPhoto}>{t(editor.photos.some(({ failed }) => failed) ? 'Retry and save' : 'Save item')}</Button>
          </div>
        </form>
      </Dialog>}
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
