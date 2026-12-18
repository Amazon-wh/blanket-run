import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { dispatchApi, dispatchError } from '../../services/dispatchService';
import { scanQrToken } from '../../services/qrService';
import type { Delivery, TaskOffer, VolunteerProfile } from '../../types/domain';

const panel = 'rounded-xl border border-slate-200 bg-white p-5 shadow-sm';
const primary = 'rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50';
const secondary = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50';
const input = 'block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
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
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Volunteer dispatch</h1>
        <Link className={secondary} to="/volunteer/tasks">My tasks</Link>
      </header>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status">Loading volunteer profile…</p>}
      {!loading && (!profile || !profile.location) && !isDemoSession && (
        <form className={`${panel} grid max-w-xl gap-3 sm:grid-cols-2`} onSubmit={setup}>
          <h2 className="font-semibold sm:col-span-2">Set up your volunteer profile</h2>
          <label className="text-sm">Name<input className={input} name="name" defaultValue={user?.name} required maxLength={120} /></label>
          <label className="text-sm">Area<input className={input} name="area" required maxLength={200} /></label>
          <label className="text-sm">Latitude<input className={input} name="latitude" type="number" step="any" min={-90} max={90} required /></label>
          <label className="text-sm">Longitude<input className={input} name="longitude" type="number" step="any" min={-180} max={180} required /></label>
          <label className="text-sm">Vehicle
            <select className={input} name="vehicleType">{['FOOT', 'BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK'].map((vehicle) =>
              <option key={vehicle} value={vehicle}>{vehicle.toLowerCase()}</option>)}</select>
          </label>
          <label className="text-sm">Capacity in units<input className={input} name="capacity" type="number" defaultValue={10} min={1} max={5000} required /></label>
          <button className={primary} disabled={busy}>Save and go available</button>
        </form>
      )}
      {profile?.location && (
        <section className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
          <div>
            <h2 className="font-semibold">{profile.name}</h2>
            <p className="text-sm text-slate-600">{profile.vehicleType} · Capacity {profile.capacityUnits} units · {profile.status}</p>
          </div>
          <button className={secondary} disabled={busy} onClick={() => void run(async () => {
            await api.setAvailability(profile.status === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE');
            await refresh();
          })}>{profile.status === 'AVAILABLE' ? 'Go offline' : 'Go available'}</button>
        </section>
      )}
      {profile?.status === 'AVAILABLE' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Eligible pickups</h2>
            <button className={secondary} disabled={busy} onClick={() => void run(refresh)}>Refresh pickups</button>
          </div>
          {offers.length === 0 && !cursor && <p className="text-sm text-slate-600">There are no pickups available for you right now.</p>}
          {offers.map((offer) => (
            <article className={`${panel} flex flex-wrap items-center justify-between gap-3`}
              key={`${offer.requestId}:${offer.itemType}:${offer.centerId}`}>
              <div>
                <h3 className="font-semibold">{offer.quantity} × {offer.itemType.toLowerCase()} · {offer.shelterName}</h3>
                <p className="text-sm text-slate-600">Pickup at {offer.centerName} · {offer.urgency.toLowerCase()} urgency</p>
              </div>
              <button className={primary} disabled={busy} onClick={() => claim(offer)}>Claim pickup</button>
            </article>
          ))}
          {cursor && <button className={secondary} disabled={busy} onClick={() => void run(async () => {
            const page = await api.offers(cursor);
            setOffers((previous) => [...previous, ...page.data]);
            setCursor(page.nextCursor);
          })}>Load more pickups</button>}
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

  return (
    <div className="space-y-4">
      <Link className="text-sm underline" to="/volunteer">Back to dispatch</Link>
      <h1 className="text-xl font-semibold">My tasks</h1>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading && <p role="status">Loading tasks…</p>}
      {!loading && tasks.length === 0 && !error && <p className="text-sm text-slate-600">You have no tasks yet.</p>}
      {tasks.map((task) => (
        <Link key={task.deliveryId} className={`${panel} flex items-center justify-between gap-3 hover:border-slate-500`}
          to={`/volunteer/tasks/${task.deliveryId}`}>
          <span>{task.quantity} × {task.itemType.toLowerCase()} · {task.centerId} → {task.shelterId}</span>
          <span className="text-sm text-slate-600">{taskLabel[task.status]}</span>
        </Link>
      ))}
      {cursor && <button className={secondary} disabled={loading} onClick={() => void load(cursor)}>Load more tasks</button>}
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
      <p className="text-sm text-slate-600">Scan the QR code on the bundle or enter its pickup token.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {scanning && <video ref={video} autoPlay muted playsInline className="max-h-64 w-full rounded-lg bg-slate-900" />}
      <label className="block text-sm font-medium">Pickup QR token
        <input className={input} required maxLength={128} value={token} onChange={(event) => setToken(event.target.value)} />
      </label>
      <div className="flex gap-2">
        <button className={primary} disabled={busy || !token.trim()}>Verify pickup</button>
        <button className={secondary} type="button" disabled={busy} onClick={() => { setError(''); setScanning(!scanning); }}>
          {scanning ? 'Stop camera' : 'Scan with camera'}
        </button>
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
      <Link className="text-sm underline" to="/volunteer/tasks">Back to my tasks</Link>
      <h1 className="text-xl font-semibold">Delivery task</h1>
      {loading && <p role="status">Loading delivery…</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {task && (
        <section className={`${panel} max-w-xl space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{task.quantity} × {task.itemType.toLowerCase()}</h2>
            <StatusBadge value={task.status} />
          </div>
          <p className="text-sm text-slate-600">Centre {task.centerId} → shelter {task.shelterId} · Bundle {task.bundleId}</p>
          {(task.status === 'ASSIGNED' || task.status === 'PICKUP_PENDING') && (
            <>
              <p className="text-sm">{seconds ? `Pickup due in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Pickup deadline passed.'}</p>
              <div className="flex gap-2">
                {task.status === 'ASSIGNED' && <button className={primary} disabled={busy || !seconds}
                  onClick={() => void run(() => api.reservation(task, 'confirm'))}>Accept task</button>}
                <button className={secondary} disabled={busy} onClick={() => void run(() => api.reservation(task, 'cancel'))}>Cancel reservation</button>
              </div>
              {task.status === 'PICKUP_PENDING' && seconds > 0 && <PickupForm busy={busy} onPickup={(token) => void run(() => api.pickup(id, token))} />}
            </>
          )}
          {task.status === 'IN_TRANSIT' && (
            <>
              <p className="text-sm">{task.deliveredQuantity} received · {task.remainingQuantity} in custody</p>
              {task.reallocationRequired && <p role="status" className="text-sm text-amber-800">Dispatch is arranging a new shelter for the remaining units. Keep them in your custody.</p>}
              {task.pendingReceipt ? <p className="text-sm">Awaiting shelter confirmation for {task.pendingReceipt.reportedQuantity} {task.pendingReceipt.reportedQuantity === 1 ? 'unit' : 'units'}.</p> : !task.reallocationRequired &&
                <form onSubmit={report} className="space-y-3">
                  <label className="block text-sm">Units dropped off<input className={input} name="quantity" type="number" min={1}
                    max={task.remainingQuantity} defaultValue={task.remainingQuantity} key={task.remainingQuantity} required /></label>
                  <label className="block text-sm">Drop-off notes<textarea className={input} name="notes" maxLength={500} /></label>
                  <button className={primary} disabled={busy}>Report drop-off</button>
                </form>}
            </>
          )}
          {task.status === 'DELIVERED' && <p className="text-sm text-emerald-700">The shelter confirmed all {task.deliveredQuantity} units.</p>}
          <button className={secondary} disabled={busy} onClick={() => void run(async () => {})}>Refresh task</button>
        </section>
      )}
    </div>
  );
}
