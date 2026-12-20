import { useTranslation } from 'react-i18next';
import { Journey, SectionTitle } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { Localized } from '../../locales/i18n';
import { Truck, ClipboardList, Package, ArrowRight, Route, MapPin, RefreshCw, ScanLine, Save, PackageCheck } from 'lucide-react';
import { Card } from '../../components/ui/surfaces';
import { PageIntro } from '../../components/PageIntro';
import { Dialog } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { dispatchApi, dispatchError } from '../../services/dispatchService';
import { scanQrToken } from '../../services/qrService';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import type { Delivery, TaskOffer, VolunteerProfile } from '../../types/domain';

const panel = 'paper-panel p-5';
const input = 'block w-full rounded-lg border border-input px-3 py-2 text-sm';
const deliverySteps = ['Accept', 'Pick up', 'Drop off', 'Shelter confirms'] as const;

export function VolunteerOverviewPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const actorId = user?.userId ?? '';
  const api = useMemo(() => dispatchApi(isDemoSession, actorId), [isDemoSession, actorId]);
  const navigate = useNavigate();
  const [profile, setProfile] = useState<VolunteerProfile | null>(null);
  const [activeDelivery, setActiveDelivery] = useState<Delivery>();
  const [offers, setOffers] = useState<TaskOffer[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keys = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    const [nextProfile, offersPage, firstTasks] = await Promise.all([api.profile(), api.offers(), api.tasks()]);
    let tasks = firstTasks;
    let active = tasks.data.find((task) => ['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].includes(task.status));
    while (!active && tasks.nextCursor) {
      tasks = await api.tasks(tasks.nextCursor);
      active = tasks.data.find((task) => ['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].includes(task.status));
    }
    setProfile(nextProfile);
    setActiveDelivery(active);
    setOffers(offersPage.data);
    setCursor(offersPage.nextCursor);
  }, [api]);

  useEffect(() => {
    void refresh().catch((err: unknown) => setError(dispatchError(err))).finally(() => setLoading(false));
  }, [refresh]);
  useRealtimeRefresh(() => { void refresh().catch((err: unknown) => setError(dispatchError(err))); }, [
    'delivery.assigned', 'delivery.status', 'request.updated', 'inventory.updated', 'volunteer.updated',
  ]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(dispatchError(err));
    } finally {
      setBusy(false);
    }
  }

  function setup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      const location = { latitude: Number(fields.get('latitude')), longitude: Number(fields.get('longitude')) };
      await api.setup({
        ...location, name: String(fields.get('name')).trim(), location: String(fields.get('area')).trim(),
        carryingCapacity: Number(fields.get('capacity')), vehicleType: String(fields.get('vehicleType')),
      });
      await api.setAvailability('AVAILABLE');
      await refresh();
    });
  }

  function claim(offer: TaskOffer) {
    const fingerprint = JSON.stringify([offer.centerId, offer.requestId, offer.itemType, offer.quantity, offer.bundleId]);
    const key = keys.current.get(fingerprint) ?? crypto.randomUUID();
    keys.current.set(fingerprint, key);
    void run(async () => {
      const reservation = await api.claim(offer, key);
      keys.current.delete(fingerprint);
      navigate(`/volunteer/tasks/${reservation.deliveryId}`);
    });
  }

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={isDemoSession} />
      <PageIntro title="Find a delivery" description="Choose a pickup you can make and bring the supplies to a shelter." icon={Truck}
        action={<Button variant="outline" asChild><Link to="/volunteer/tasks"><Localized text="My deliveries" /></Link></Button>} />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status">Loading volunteer profile…</p>}
      {!loading && (!profile || !profile.location) && !isDemoSession && (
        <form className={`${panel} grid max-w-xl gap-3 sm:grid-cols-2`} onSubmit={setup}>
          <h2 className="font-semibold sm:col-span-2">Set up your volunteer profile</h2>
          <label className="text-sm">Name<input className={input} name="name" defaultValue={user?.name} required maxLength={120} /></label>
          <label className="text-sm">Area<input className={input} name="area" required maxLength={200} /></label>
          <label className="text-sm"><Localized text="Latitude" /><input className={input} name="latitude" type="number" step="any" min={-90} max={90} required /></label>
          <label className="text-sm"><Localized text="Longitude" /><input className={input} name="longitude" type="number" step="any" min={-180} max={180} required /></label>
          <label className="text-sm">Vehicle
            <select className={input} name="vehicleType">{['FOOT', 'BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK'].map((vehicle) =>
              <option key={vehicle} value={vehicle}>{vehicle.toLowerCase()}</option>)}</select>
          </label>
          <label className="text-sm">Capacity in units<input className={input} name="capacity" type="number" defaultValue={10} min={1} max={5000} required /></label>
          <Button disabled={busy}><Save aria-hidden /> Save and go available</Button>
        </form>
      )}
      {activeDelivery ? (
        <section className="sticker-surface space-y-3 bg-sky p-4 sm:p-6">
          <SectionTitle title="Current delivery" icon={Truck} action={<StatusBadge value={activeDelivery.status} />} />
          <p className="font-semibold">{activeDelivery.remainingQuantity} × {t(activeDelivery.itemType)}</p>
          <p className="text-sm text-muted-foreground">{activeDelivery.centerId} → {activeDelivery.shelterId}</p>
          <Button asChild><Link to={`/volunteer/tasks/${activeDelivery.deliveryId}`}>{t('Continue delivery')} <ArrowRight aria-hidden /></Link></Button>
        </section>
      ) : <>
        {profile?.location && <div className="sticker-surface bg-mint p-4">
          <SectionTitle title="Your availability" description="Go available when you are ready to take a pickup. Check the pickup and drop-off locations before accepting." action={<Button variant="outline" disabled={busy || profile.status === 'BUSY'} onClick={() => void run(async () => {
            await api.setAvailability(profile.status === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE');
            await refresh();
          })}>{t(profile.status === 'AVAILABLE' ? 'Go offline' : 'Go available')}</Button>} />
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><StatusBadge value={profile.status} /> {profile.name} · {t(profile.vehicleType)} · {t('Carrying capacity')} {profile.capacityUnits}</p>
        </div>}
        {profile?.status === 'AVAILABLE' ? (
          <section className="space-y-3">
            <SectionTitle title="Available deliveries" action={<Button variant="outline" iconOnly aria-label={t('Refresh pickups')} title={t('Refresh pickups')} disabled={busy} onClick={() => void run(refresh)}><RefreshCw aria-hidden /></Button>} />
            {offers.length === 0 && !cursor && <p className="text-sm text-muted-foreground">There are no pickups available for you right now.</p>}
            {offers.map((offer) => (
              <article className="paper-panel grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                key={`${offer.requestId}:${offer.itemType}:${offer.centerId}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-xl font-semibold">{offer.quantity} × {t(offer.itemType)}</h3><StatusBadge value={offer.urgency} /></div>
                  <ol className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    <li className="rounded-xl bg-accent/60 p-2"><strong className="block">{t('Pick up')}</strong>{offer.centerName}</li>
                    <li className="rounded-xl bg-sky p-2"><strong className="block">{t('Drop off')}</strong>{offer.shelterName}</li>
                  </ol>
                </div>
                <Button disabled={busy} onClick={() => claim(offer)}>{t('Take this delivery')} <ArrowRight aria-hidden /></Button>
              </article>
            ))}
            {cursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
              const page = await api.offers(cursor);
              setOffers((previous) => [...previous, ...page.data]);
              setCursor(page.nextCursor);
            })}>Load more pickups</Button>}
          </section>
        ) : !loading && profile?.location && <p className="paper-panel p-4 text-muted-foreground">{t('Set your availability to see deliveries you can take.')}</p>}
      </>}

    </div>
  );
}

export function VolunteerTasksPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const actorId = user?.userId ?? '';
  const api = useMemo(() => dispatchApi(isDemoSession, actorId), [isDemoSession, actorId]);
  const [tasks, setTasks] = useState<Delivery[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (next?: string) => {
    setLoading(true);
    setError('');
    try {
      const page = await api.tasks(next);
      setTasks((current) => next ? [...current, ...page.data] : page.data);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(dispatchError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeRefresh(() => { void load(); }, ['delivery.assigned', 'delivery.status']);

  return (
    <div className="space-y-4">
      <Link className="text-sm underline" to="/volunteer"><Localized text="Find a delivery" /></Link>
      <PageIntro title="My deliveries" description="Open a delivery to see where to go and what to do next." icon={ClipboardList} />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status">Loading tasks…</p>}
      {!loading && tasks.length === 0 && !error && (
        <Card className="p-5">
          <span className="mb-3 grid size-11 place-items-center rounded-xl bg-mint"><Truck aria-hidden /></span>
          <h2 className="font-bold">You have no deliveries yet</h2>
          <p className="my-2 text-sm text-muted-foreground">Choose an available pickup to get started.</p>
          <Button asChild><Link to="/volunteer"><Localized text="Find a delivery" /></Link></Button>
        </Card>
      )}
      {tasks.length > 0 && <div className="space-y-2">
      {tasks.map((task) => (
        <Link key={task.deliveryId} className={`${panel} flex flex-wrap items-center justify-between gap-3 hover:bg-muted`}
          to={`/volunteer/tasks/${task.deliveryId}`}>
          <span><strong className="block font-display text-lg">{task.quantity} × {t(task.itemType)}</strong><span className="text-sm">{task.centerId} → {task.shelterId}</span></span>
          <StatusBadge value={task.status} />
        </Link>
      ))}
      </div>}
      {cursor && <Button variant="outline" disabled={loading} onClick={() => void load(cursor)}>Load more tasks</Button>}
    </div>
  );
}

function PickupForm({ busy, onPickup }: { busy: boolean; onPickup: (token: string) => void }) {
  const { t } = useTranslation();
  const [token, setToken] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!scanning || !video.current) return;
    return scanQrToken(video.current, (value) => {
      setToken(value);
      setScanning(false);
    }, (message) => {
      setError(message);
      setScanning(false);
    });
  }, [scanning]);

  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onPickup(token.trim()); }}>
      <p className="text-sm text-muted-foreground">{t('Scan the bundle’s QR code with your camera or enter its pickup code below.')}</p>
      {error && <p role="alert" className="text-sm text-red-700">{error} {t('Enter the pickup code below to continue.')}</p>}
      {scanning && <video ref={video} autoPlay muted playsInline className="max-h-64 w-full rounded-lg bg-primary" />}
      <label className="block text-sm font-medium">{t('Pickup code')}
        <input className={input} required maxLength={128} value={token} onChange={(event) => setToken(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !token.trim()}>{t('Verify pickup')}</Button>
        <Button variant="outline" type="button" disabled={busy} onClick={() => { setError(''); setScanning(!scanning); }}>
          <ScanLine aria-hidden /> {t(scanning ? 'Stop camera' : 'Scan with camera')}
        </Button>
      </div>
    </form>
  );
}

export function VolunteerTaskDetailPage() {
  const { id = '' } = useParams();
  return <VolunteerTaskDetail key={id} id={id} />;
}

function VolunteerTaskDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const actorId = user?.userId ?? '';
  const api = useMemo(() => dispatchApi(isDemoSession, actorId), [isDemoSession, actorId]);
  const [task, setTask] = useState<Delivery>();
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [needsSync, setNeedsSync] = useState(false);
  const actionPending = useRef(false);
  const readVersion = useRef(0);
  const receiptKey = useRef({ fingerprint: '', key: '' });

  const refresh = useCallback(async () => {
    const version = ++readVersion.current;
    const latest = await api.task(id);
    if (version === readVersion.current) {
      setTask(latest);
      setNeedsSync(false);
    }
  }, [api, id]);

  const reload = useCallback(async () => {
    if (actionPending.current) return;
    try {
      await refresh();
      setError('');
    } catch (err) {
      setError(dispatchError(err));
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => { void reload(); }, [reload]);
  useRealtimeRefresh(() => { void reload(); }, ['delivery.assigned', 'delivery.status']);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const unpicked = task?.status === 'ASSIGNED' || task?.status === 'PICKUP_PENDING';
  const seconds = task ? Math.max(0, Math.ceil((Date.parse(task.expiresAt) - now) / 1000)) : 0;
  const canCancel = unpicked && seconds > 0;
  useEffect(() => {
    if (canCancel || busy) return;
    setCancelOpen(false);
    if (!unpicked) return;
    void reload();
    const timer = window.setInterval(() => { void reload(); }, 15000);
    return () => window.clearInterval(timer);
  }, [busy, canCancel, reload, unpicked]);

  async function run(action: () => Promise<unknown>, cancellation = false) {
    if (actionPending.current || needsSync) return;
    actionPending.current = true;
    ++readVersion.current;
    setBusy(true);
    setError('');
    setCancelError('');
    let succeeded = false;
    try {
      await action();
      succeeded = true;
      if (cancellation) {
        setTask((current) => current && { ...current, status: 'CANCELLED', remainingQuantity: 0 });
        setCancelOpen(false);
      }
    } catch (err) {
      (cancellation ? setCancelError : setError)(dispatchError(err));
    }
    try {
      await refresh();
    } catch {
      setNeedsSync(true);
      setError(t(succeeded ? 'Delivery updated. Refresh to see the latest details.' : 'Could not check the delivery status. Refresh before trying again.'));
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  }

  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const payload = { deliveredQuantity: Number(fields.get('quantity')), notes: String(fields.get('notes')).trim() || undefined };
    const fingerprint = JSON.stringify([id, payload]);
    if (receiptKey.current.fingerprint !== fingerprint) receiptKey.current = { fingerprint, key: crypto.randomUUID() };
    void run(async () => {
      await api.complete(id, payload, receiptKey.current.key);
      receiptKey.current = { fingerprint: '', key: '' };
    });
  }

  const actionsDisabled = busy || needsSync;
  return (
    <div className="space-y-4">
      <Link className="text-sm underline" to="/volunteer/tasks">{t('Back to my deliveries')}</Link>
      <PageIntro title="Delivery details" description="Pick up the supplies, then record what you drop off." icon={Truck} />
      {loading && <p role="status">{t('Loading delivery…')}</p>}
      {!loading && !task && <Button variant="outline" onClick={() => void reload()}>{t('Refresh delivery')}</Button>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {task && (
        <div className="work-grid">
        <section className="paper-panel space-y-5 p-4 sm:p-6">
          <SectionTitle title="Delivery progress" description="Scan the bundle at pickup. After drop-off, record what you handed over so the shelter can confirm it." action={<div className="flex flex-wrap items-center gap-2">
            <StatusBadge value={task.status} />
            <Button variant="outline" iconOnly aria-label={t('Refresh delivery')} title={t('Refresh delivery')} disabled={busy} onClick={() => void reload()}><RefreshCw aria-hidden /></Button>
          </div>} />
          {(unpicked || task.status === 'IN_TRANSIT' || task.status === 'DELIVERED') && <Journey steps={deliverySteps} current={task.status === 'ASSIGNED' ? 0 : task.status === 'PICKUP_PENDING' ? 1 : task.status === 'IN_TRANSIT' ? task.pendingReceipt ? 3 : 2 : task.status === 'DELIVERED' ? 4 : -1} />}
          <div className="flex flex-wrap items-center gap-2 font-bold"><Package className="size-5" aria-hidden />{task.quantity} × {t(task.itemType)}</div>
          {unpicked && (
            <>
              <p className="text-sm">{seconds ? t('Pickup due in {{time}}', { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }) : t('The pickup window has ended. Dispatch will release the reservation.')}</p>
              {seconds > 0 && <>
                <p className="text-sm">{t(task.status === 'ASSIGNED' ? 'Accept this reservation when you are ready to collect the supplies.' : 'Verify the bundle at the collection centre before you leave.')}</p>
                {task.status === 'ASSIGNED' && <Button disabled={actionsDisabled} onClick={() => void run(() => api.reservation(task, 'confirm'))}>{t('Accept delivery')}</Button>}
                {task.status === 'PICKUP_PENDING' && <PickupForm busy={actionsDisabled} onPickup={(token) => void run(() => api.pickup(id, token))} />}
                <div><Button variant="ghost" disabled={actionsDisabled} onClick={() => { setCancelError(''); setCancelOpen(true); }}>{t('Cancel delivery')}</Button></div>
              </>}
            </>
          )}
          <Dialog open={cancelOpen && (canCancel || busy)} busy={busy} onClose={() => setCancelOpen(false)}
            initialFocusSelector="[data-keep-delivery]" title={t('Cancel this delivery?')}
            description={t('Cancelling releases the reservation so dispatch can assign the supplies again.')}>
            <p className="mb-4 text-sm font-semibold">{task.quantity} × {t(task.itemType)} · {t('Collection centre')} {task.centerId}</p>
            {cancelError && <p role="alert" className="mb-3 text-sm text-red-700">{cancelError}</p>}
            {needsSync && <Button variant="outline" onClick={() => void reload()}>{t('Refresh delivery')}</Button>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button data-keep-delivery variant="outline" disabled={busy} onClick={() => setCancelOpen(false)}>{t('Keep delivery')}</Button>
              <Button variant="destructive" disabled={actionsDisabled || !canCancel}
                onClick={() => void run(() => api.reservation(task, 'cancel'), true)}>{t(busy ? 'Cancelling…' : 'Confirm cancellation')}</Button>
            </div>
          </Dialog>
          {task.status === 'IN_TRANSIT' && (
            <>
              <p className="text-sm">{t('{{received}} confirmed by the shelter · {{remaining}} awaiting confirmation or still with you', { received: task.deliveredQuantity, remaining: task.remainingQuantity })}</p>
              {task.reallocationRequired && <p role="status" className="text-sm text-amber-800">{t('Dispatch is arranging a new shelter for the remaining supplies. Keep them with you.')}</p>}
              {task.pendingReceipt ? <p className="text-sm">{t('The shelter is reviewing your drop-off of {{quantity}} units.', { quantity: task.pendingReceipt.reportedQuantity })}</p> : !task.reallocationRequired &&
                <form onSubmit={report} className="space-y-3">
                  <label className="block text-sm">{t('Items dropped off')}<input disabled={actionsDisabled} className={input} name="quantity" type="number" min={1}
                    max={task.remainingQuantity} defaultValue={task.remainingQuantity} key={`${task.shelterId}:${task.remainingQuantity}`} required /></label>
                  <label className="block text-sm">{t('Drop-off notes')}<textarea disabled={actionsDisabled} className={input} name="notes" maxLength={500} /></label>
                  <Button disabled={actionsDisabled}><PackageCheck aria-hidden /> {t('Report drop-off')}</Button>
                </form>}
              <p className="text-sm text-muted-foreground">{t('If you cannot complete the delivery, keep any undelivered supplies with you and contact your dispatch coordinator.')}</p>
            </>
          )}
          {(task.status === 'CANCELLED' || task.status === 'EXPIRED') && <div className="space-y-3" role="status">
            <p>{t(task.status === 'CANCELLED' ? 'Delivery cancelled. The supplies are available for reassignment.' : 'Pickup expired. Dispatch has released the reservation.')}</p>
            <Button asChild><Link to="/volunteer">{t('Find a delivery')}</Link></Button>
          </div>}
          {task.status === 'DELIVERED' && <p className="text-sm text-emerald-700">{t('The shelter confirmed all {{quantity}} units.', { quantity: task.deliveredQuantity })}</p>}
        </section>
        <aside className="work-rail">
          <WorkflowSticker variant="ticket" title="Delivery route" icon={Route}>
            <ol className="space-y-4 border-t border-dashed border-primary/35 pt-3">
              <li className="relative flex gap-3 after:absolute after:top-8 after:bottom-[-1rem] after:left-[15px] after:border-l after:border-dashed after:border-primary/70">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Package className="size-4" aria-hidden /></span>
                <div className="min-w-0"><strong className="block">{t('Pick up')}</strong><span className="text-sm">{t('Collection centre')} {task.centerId}</span></div>
              </li>
              <li className="flex gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-primary bg-card text-primary"><MapPin className="size-4" aria-hidden /></span>
                <div className="min-w-0"><strong className="block">{t('Drop off')}</strong><span className="text-sm">{t('Shelter')} {task.shelterId}</span></div>
              </li>
            </ol>
            {task.bundleId && <p className="border-t border-dashed border-primary/35 pt-3 text-sm">{t('Bundle')} <strong>{task.bundleId}</strong></p>}
          </WorkflowSticker>
        </aside>
        </div>
      )}
    </div>
  );
}
