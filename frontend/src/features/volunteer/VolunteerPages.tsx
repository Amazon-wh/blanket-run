import { Localized } from '../../locales/i18n';
import { Truck, ClipboardList } from 'lucide-react';
import { Card } from '../../components/ui/surfaces';
import { PageIntro } from '../../components/PageIntro';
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

const panel = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'block w-full rounded-lg border border-input px-3 py-2 text-sm';
const taskLabel = {
  ASSIGNED: 'Awaiting acceptance', PICKUP_PENDING: 'Awaiting QR pickup', IN_TRANSIT: 'In transit',
  DELIVERED: 'Delivered', EXPIRED: 'Expired', CANCELLED: 'Cancelled', EXCEPTION: 'Exception',
};

export function VolunteerOverviewPage() {
  const { user, isDemoSession } = useAuth();
  const actorId = user?.userId ?? '';
  const api = useMemo(() => dispatchApi(isDemoSession, actorId), [isDemoSession, actorId]);
  const navigate = useNavigate();
  const [profile, setProfile] = useState<VolunteerProfile | null>(null);
  const [offers, setOffers] = useState<TaskOffer[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keys = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    const [nextProfile, page] = await Promise.all([api.profile(), api.offers()]);
    setProfile(nextProfile);
    setOffers(page.data);
    setCursor(page.nextCursor);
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
          <Button disabled={busy}>Save and go available</Button>
        </form>
      )}
      {profile?.location && (
        <section className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
          <div>
            <h2 className="font-semibold">{profile.name}</h2>
            <p className="text-sm text-muted-foreground">{profile.vehicleType} · Capacity {profile.capacityUnits} units · {profile.status}</p>
          </div>
          <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
            await api.setAvailability(profile.status === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE');
            await refresh();
          })}>{profile.status === 'AVAILABLE' ? 'Go offline' : 'Go available'}</Button>
        </section>
      )}
      {profile?.status === 'AVAILABLE' && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 gap-3">
            <h2 className="font-semibold">Available deliveries</h2>
            <Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>Refresh pickups</Button>
          </div>
          {offers.length === 0 && !cursor && <p className="text-sm text-muted-foreground">There are no pickups available for you right now.</p>}
          {offers.map((offer) => (
            <article className={`${panel} flex flex-wrap items-center justify-between gap-3`}
              key={`${offer.requestId}:${offer.itemType}:${offer.centerId}`}>
              <div>
                <h3 className="font-semibold">{offer.quantity} × {offer.itemType.toLowerCase()} · {offer.shelterName}</h3>
                <p className="text-sm text-muted-foreground">Pickup at {offer.centerName} · {offer.urgency.toLowerCase()} urgency</p>
              </div>
              <Button disabled={busy} onClick={() => claim(offer)}>Take this delivery</Button>
            </article>
          ))}
          {cursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
            const page = await api.offers(cursor);
            setOffers((previous) => [...previous, ...page.data]);
            setCursor(page.nextCursor);
          })}>Load more pickups</Button>}
        </section>
      )}
    </div>
  );
}

export function VolunteerTasksPage() {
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
      {tasks.map((task) => (
        <Link key={task.deliveryId} className={`${panel} flex flex-wrap items-center justify-between gap-2 gap-3 hover:border-slate-500`}
          to={`/volunteer/tasks/${task.deliveryId}`}>
          <span>{task.quantity} × {task.itemType.toLowerCase()} · {task.centerId} → {task.shelterId}</span>
          <span className="text-sm text-muted-foreground">{taskLabel[task.status]}</span>
        </Link>
      ))}
      {cursor && <Button variant="outline" disabled={loading} onClick={() => void load(cursor)}>Load more tasks</Button>}
    </div>
  );
}

function PickupForm({ busy, onPickup }: { busy: boolean; onPickup: (token: string) => void }) {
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
      <p className="text-sm text-muted-foreground">Scan the bundle’s QR code with your camera or enter its pickup code below.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error} Enter the pickup code below to continue.</p>}
      {scanning && <video ref={video} autoPlay muted playsInline className="max-h-64 w-full rounded-lg bg-primary" />}
      <label className="block text-sm font-medium">Pickup code
        <input className={input} required maxLength={128} value={token} onChange={(event) => setToken(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !token.trim()}>Verify pickup</Button>
        <Button variant="outline" type="button" disabled={busy} onClick={() => { setError(''); setScanning(!scanning); }}>
          {scanning ? 'Stop camera' : 'Scan with camera'}
        </Button>
      </div>
    </form>
  );
}

export function VolunteerTaskDetailPage() {
  const { id = '' } = useParams();
  const { user, isDemoSession } = useAuth();
  const actorId = user?.userId ?? '';
  const api = useMemo(() => dispatchApi(isDemoSession, actorId), [isDemoSession, actorId]);
  const [task, setTask] = useState<Delivery>();
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const receiptKey = useRef({ fingerprint: '', key: '' });

  const refresh = useCallback(async () => setTask(await api.task(id)), [api, id]);

  useEffect(() => {
    void refresh().catch((err: unknown) => setError(dispatchError(err))).finally(() => setLoading(false));
  }, [refresh]);
  useRealtimeRefresh(() => { void refresh().catch((err: unknown) => setError(dispatchError(err))); }, [
    'delivery.assigned', 'delivery.status',
  ]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(dispatchError(err));
      void refresh().catch(() => {});
    } finally {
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

  const seconds = task ? Math.max(0, Math.ceil((Date.parse(task.expiresAt) - now) / 1000)) : 0;
  return (
    <div className="space-y-4">
      <Link className="text-sm underline" to="/volunteer/tasks">Back to my deliveries</Link>
      <PageIntro title="Delivery details" description="Pick up the supplies, then record what you drop off." icon={Truck} />
      {loading && <p role="status">Loading delivery…</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {task && (
        <section className={`${panel} max-w-xl space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{task.quantity} × {task.itemType.toLowerCase()}</h2>
            <StatusBadge value={task.status} />
          </div>
          <ol className="grid gap-2 sm:grid-cols-2">
            <li className="rounded-xl bg-muted p-3"><strong className="block">1. Pick up</strong> Centre {task.centerId}</li>
            <li className="rounded-xl bg-mint p-3"><strong className="block">2. Drop off</strong> Shelter {task.shelterId}</li>
          </ol>
          <p className="text-sm text-muted-foreground">Bundle {task.bundleId}</p>
          {(task.status === 'ASSIGNED' || task.status === 'PICKUP_PENDING') && (
            <>
              <p className="text-sm">{seconds ? `Pickup due in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Pickup deadline passed.'}</p>
              <div className="flex flex-wrap gap-2">
                {task.status === 'ASSIGNED' && <Button disabled={busy || !seconds}
                  onClick={() => void run(() => api.reservation(task, 'confirm'))}>Accept delivery</Button>}
                <Button variant="outline" disabled={busy} onClick={() => void run(() => api.reservation(task, 'cancel'))}>Cancel delivery</Button>
              </div>
              {task.status === 'PICKUP_PENDING' && seconds > 0 && <PickupForm busy={busy} onPickup={(token) => void run(() => api.pickup(id, token))} />}
            </>
          )}
          {task.status === 'IN_TRANSIT' && (
            <>
              <p className="text-sm">{task.deliveredQuantity} received · {task.remainingQuantity} still with you</p>
              {task.reallocationRequired && <p role="status" className="text-sm text-amber-800">Dispatch is arranging a new shelter for the remaining units. Keep them in your custody.</p>}
              {task.pendingReceipt ? <p className="text-sm">Awaiting shelter confirmation for {task.pendingReceipt.reportedQuantity} {task.pendingReceipt.reportedQuantity === 1 ? 'unit' : 'units'}.</p> : !task.reallocationRequired &&
                <form onSubmit={report} className="space-y-3">
                  <label className="block text-sm">Units dropped off<input className={input} name="quantity" type="number" min={1}
                    max={task.remainingQuantity} defaultValue={task.remainingQuantity} key={task.remainingQuantity} required /></label>
                  <label className="block text-sm">Drop-off notes<textarea className={input} name="notes" maxLength={500} /></label>
                  <Button disabled={busy}>Report drop-off</Button>
                </form>}
            </>
          )}
          {task.status === 'DELIVERED' && <p className="text-sm text-emerald-700">The shelter confirmed all {task.deliveredQuantity} units.</p>}
          <Button variant="outline" disabled={busy} onClick={() => void run(async () => {})}>Refresh delivery</Button>
        </section>
      )}
    </div>
  );
}
