import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import {
  adminApi, type Assignment, type AuditEvent, type Destination, type MapDelivery,
  type MapRequest, type MapSnapshot, type Match, type Recommendation, type RoutePreview,
} from '../../services/adminService';
import { dispatchError } from '../../services/dispatchService';
import type { GeoPoint, ItemType } from '../../types/domain';
import type { MapPin } from './CommandMap';

const CommandMap = lazy(() => import('./CommandMap').then(({ CommandMap }) => ({ default: CommandMap })));

const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50';
const select = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';
const panel = 'space-y-3 rounded-xl border border-slate-200 bg-white p-4';
const empty: MapSnapshot = { centres: [], shelters: [], volunteers: [], requests: [], activeDeliveries: [] };
const scoreLabels: Record<string, string> = { deliveryFeasibility: 'Feasibility', urgency: 'Urgency', stockSuitability: 'Stock', volunteerSuitability: 'Capacity' };
const layerLabels = { centre: 'Centres', shelter: 'Shelters', volunteer: 'Volunteers', delivery: 'Deliveries' };
type Selection = { kind: MapPin['kind'] | 'request'; id: string };
type Mode = 'map' | 'requests' | 'inventory' | 'deliveries';

function stopPoints(points: GeoPoint[]): Array<[number, number]> {
  return points.map(({ latitude, longitude }) => [latitude, longitude]);
}

function requestLabel(request: MapRequest, snapshot: MapSnapshot) {
  return snapshot.shelters.find((shelter) => shelter.shelterId === request.shelterId)?.name ?? request.shelterId;
}

export function AdminDispatchPage({ mode = 'map' }: { mode?: Mode }) {
  const { isDemoSession } = useAuth();
  const api = useMemo(() => adminApi(isDemoSession), [isDemoSession]);
  const [snapshot, setSnapshot] = useState(empty);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [itemFilter, setItemFilter] = useState<ItemType | ''>('');
  const [urgency, setUrgency] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState('');
  const [layers, setLayers] = useState({ centre: true, shelter: true, volunteer: true, delivery: true });
  const [matchingItem, setMatchingItem] = useState<ItemType>('BLANKET');
  const [split, setSplit] = useState(false);
  const [matches, setMatches] = useState<Recommendation>();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [reason, setReason] = useState('');
  const [volunteerId, setVolunteerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [route, setRoute] = useState<{ points: GeoPoint[]; estimate: RoutePreview }>();
  const operationKeys = useRef(new Map<string, string>());
  const generation = useRef(0);

  const refresh = useCallback(async () => setSnapshot(await api.snapshot()), [api]);
  useEffect(() => {
    let cancelled = false;
    void api.snapshot().then((data) => { if (!cancelled) setSnapshot(data); })
      .catch((err: unknown) => { if (!cancelled) setError(dispatchError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [api]);

  const deliveries = snapshot.activeDeliveries.filter((delivery) => (!itemFilter || delivery.itemType === itemFilter) &&
    (!urgency || delivery.urgency === urgency) && (!deliveryStatus || delivery.status === deliveryStatus));
  const requests = snapshot.requests.filter((request) => (!urgency || request.urgency === urgency) &&
    (!itemFilter || request.items.some((line) => line.itemType === itemFilter && line.outstandingQuantity > 0)));
  const selectedDelivery = snapshot.activeDeliveries.find((delivery) => selection?.kind === 'delivery' && selection.id === delivery.deliveryId);
  const selectedCentre = snapshot.centres.find((centre) => selection?.kind === 'centre' && selection.id === centre.centerId);
  const selectedVolunteer = snapshot.volunteers.find((volunteer) => selection?.kind === 'volunteer' && selection.id === volunteer.volunteerId);
  const selectedShelter = snapshot.shelters.find((shelter) => selection?.kind === 'shelter' && selection.id === shelter.shelterId);
  const activeRequest = snapshot.requests.find((request) => selection?.kind === 'request' && selection.id === request.requestId);
  const drawerRequests = selectedShelter ? requests.filter((request) => request.shelterId === selectedShelter.shelterId) : [];

  function open(kind: Selection['kind'], id: string, item?: ItemType) {
    generation.current += 1;
    setSelection({ kind, id });
    setMatches(undefined);
    setDestinations([]);
    setRoute(undefined);
    setAudit([]);
    setError('');
    setNotice('');
    setReason('');
    setVolunteerId('');
    if (item) setMatchingItem(item);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); } catch (err) { setError(dispatchError(err)); } finally { setBusy(false); }
  }

  async function write<T>(fingerprint: string, call: (key: string) => Promise<T>) {
    const key = operationKeys.current.get(fingerprint) ?? crypto.randomUUID();
    operationKeys.current.set(fingerprint, key);
    const result = await call(key);
    operationKeys.current.delete(fingerprint);
    return result;
  }

  function previewRoute(points: GeoPoint[]) {
    if (points.length < 2) return;
    const current = generation.current;
    void run(async () => {
      const estimate = await api.route(points);
      if (current === generation.current) setRoute({ points, estimate });
    });
  }

  function assign(request: MapRequest, choices: Match[]) {
    if (!matches) return;
    const assignments = choices.map(({ allocations: [allocation], volunteer }) => ({
      requestId: request.requestId, itemType: matches.itemType, centerId: allocation.centerId,
      bundleId: allocation.bundleId, volunteerId: volunteer.volunteerId, quantity: allocation.allocatedQuantity,
    }));
    void run(async () => {
      const approved = await write(JSON.stringify(assignments), (key) => api.assign(assignments, key));
      await refresh();
      open('delivery', approved[0].deliveryId);
      setNotice(`Dispatch approved for ${assignments.reduce((sum, item) => sum + item.quantity, 0)} units.`);
    });
  }

  function override(event: FormEvent<HTMLFormElement>, request: MapRequest) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const input: Assignment = {
      requestId: request.requestId, itemType: matchingItem, centerId: String(fields.get('centre')),
      volunteerId: String(fields.get('volunteer')), quantity: Number(fields.get('quantity')),
      bundleId: String(fields.get('bundle')).trim() || undefined,
    };
    const why = String(fields.get('reason')).trim();
    if (!why) return;
    void run(async () => {
      const approved = await write(JSON.stringify([input, why]), (key) => api.assign([input], key, why));
      await refresh();
      open('delivery', approved[0].deliveryId);
      setNotice('Override assigned and recorded.');
    });
  }

  function reassign(delivery: MapDelivery, target: { volunteerId: string } | { requestId: string }) {
    if (!reason.trim()) { setError('Enter an audit reason.'); return; }
    void run(async () => {
      await write(JSON.stringify([delivery.deliveryId, target, reason]), (key) =>
        api.reassign(delivery.deliveryId, target, reason.trim(), key));
      await refresh();
      setReason('');
      setDestinations([]);
      setRoute(undefined);
      setNotice('Delivery reassigned.');
    });
  }

  function showAudit(requestId: string) {
    const current = generation.current;
    void run(async () => {
      const history = await api.audit(requestId);
      if (current !== generation.current) return;
      setAudit(history);
      if (history.length === 0) setNotice('No dispatch changes have been recorded for this request.');
    });
  }

  const pins: MapPin[] = [
    ...snapshot.centres.filter((centre) => layers.centre && (!itemFilter || centre.inventory.some((row) => row.itemType === itemFilter))).map((centre): MapPin => ({
      id: centre.centerId, label: centre.name, kind: 'centre', location: centre.location, select: () => open('centre', centre.centerId),
    })),
    ...snapshot.shelters.filter((shelter) => layers.shelter && ((!urgency && !itemFilter) || requests.some((request) => request.shelterId === shelter.shelterId))).map((shelter): MapPin => ({
      id: shelter.shelterId, label: shelter.name, kind: 'shelter', location: shelter.location, select: () => open('shelter', shelter.shelterId),
    })),
    ...snapshot.volunteers.filter(() => layers.volunteer).map((volunteer): MapPin => ({
      id: volunteer.volunteerId, label: `Volunteer ${volunteer.volunteerId}`, kind: 'volunteer',
      location: volunteer.location, select: () => open('volunteer', volunteer.volunteerId),
    })),
    ...deliveries.filter((delivery) => layers.delivery && delivery.route.length > 0).map((delivery): MapPin => ({
      id: delivery.deliveryId, label: `Delivery ${delivery.deliveryId}`, kind: 'delivery',
      location: delivery.route[0], select: () => open('delivery', delivery.deliveryId),
    })),
  ];
  const lines = layers.delivery ? deliveries.map((delivery) => ({ points: stopPoints(delivery.route), estimated: true, selected: false })) : [];
  if (route) lines.push({ points: route.estimate.geometry ?? stopPoints(route.points), estimated: !route.estimate.geometry, selected: true });
  const totals = snapshot.centres.flatMap((centre) => centre.inventory.filter((item) => !itemFilter || item.itemType === itemFilter))
    .reduce((sum, item) => ({ available: sum.available + item.available, reserved: sum.reserved + item.reserved,
      pickedUp: sum.pickedUp + item.pickedUp, delivered: sum.delivered + item.delivered }),
    { available: 0, reserved: 0, pickedUp: 0, delivered: 0 });

  const requestList = (items: MapRequest[]) => items.length ? items.map((request) => (
    <button key={request.requestId} className={`${button} flex w-full justify-between text-left`}
      onClick={() => open('request', request.requestId, request.items.find((item) => item.outstandingQuantity > 0)?.itemType)}>
      <span>{requestLabel(request, snapshot)} · {request.items.map((line) => `${line.outstandingQuantity} ${line.itemType.toLowerCase()}`).join(', ')}</span>
      <StatusBadge value={request.urgency} />
    </button>
  )) : <p className="text-sm text-slate-600">No open requests match these filters.</p>;

  return (
    <div className="space-y-4">
      <DataModeBanner useMock={isDemoSession} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{mode === 'map' ? 'Logistics command map' : mode === 'requests' ? 'Shelter requests' : mode === 'inventory' ? 'Network inventory' : 'Active deliveries'}</h1>
        <div className="flex gap-2">
          {mode !== 'map' && <Link className={button} to="/admin/map">Command map</Link>}
          <button className={button} disabled={busy} onClick={() => void run(refresh)}>Refresh operations</button>
        </div>
      </header>
      {loading && <p role="status">Loading operations…</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ['Available', totals.available], ['Reserved', totals.reserved], ['In transit', totals.pickedUp],
          ['Delivered', totals.delivered], ['Open requests', requests.length], ['Available volunteers', snapshot.volunteers.length],
        ].map(([label, count]) => <div key={label} className="rounded-lg border border-slate-200 bg-white p-3">
          <dt className="text-xs text-slate-600">{label}</dt><dd className="text-xl font-semibold tabular-nums">{count}</dd>
        </div>)}
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm">Item <select className={select} value={itemFilter} onChange={(event) => setItemFilter(event.target.value as ItemType | '')}>
          <option value="">All items</option><option value="BLANKET">Blankets</option><option value="JACKET">Jackets</option>
        </select></label>
        <label className="text-sm">Urgency <select className={select} value={urgency} onChange={(event) => setUrgency(event.target.value)}>
          <option value="">All priorities</option>{['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label className="text-sm">Delivery status <select className={select} value={deliveryStatus} onChange={(event) => setDeliveryStatus(event.target.value)}>
          <option value="">All active stages</option>{['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].map((status) => <option key={status}>{status}</option>)}
        </select></label>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-3">
          {mode === 'map' && (
            <>
              <fieldset className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-white px-3 pb-2 text-sm">
                <legend className="px-1 text-xs font-medium">Map layers</legend>
                {(Object.keys(layerLabels) as MapPin['kind'][]).map((kind) => <label key={kind} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={layers[kind]} onChange={() => setLayers({ ...layers, [kind]: !layers[kind] })} />
                  {layerLabels[kind]}
                </label>)}
              </fieldset>
              <Suspense fallback={<div role="status" className="h-[440px] rounded border border-slate-200 bg-slate-100 p-4">Loading map…</div>}>
                <CommandMap pins={pins} lines={lines} selected={selection?.id ?? null} />
              </Suspense>
              <p className="text-xs text-slate-600">Dashed lines show straight-line route estimates.</p>
              {route && <p className="text-sm font-medium" role="status">{route.estimate.totalDistanceKm.toFixed(1)} km · {Math.ceil(route.estimate.totalDurationMinutes)} min · {route.estimate.source === 'AMAZON_LOCATION' ? 'Amazon Location' : 'Straight-line estimate'}</p>}
            </>
          )}
          {(mode === 'map' || mode === 'requests') && <section aria-label="Open requests" className={panel}>{requestList(requests)}</section>}
          {mode === 'inventory' && <section className={panel}>
            {snapshot.centres.map((centre) => <button key={centre.centerId} className={`${button} block w-full text-left`} onClick={() => open('centre', centre.centerId)}>{centre.name}</button>)}
          </section>}
          {(mode === 'map' || mode === 'deliveries') && <section className={panel} aria-label="Active deliveries">
            {deliveries.length === 0 && <p className="text-sm text-slate-600">No active deliveries match these filters.</p>}
            {deliveries.map((delivery) => (
              <button className={`${button} flex w-full justify-between gap-2 text-left`} key={delivery.deliveryId} onClick={() => open('delivery', delivery.deliveryId)}>
                <span>{delivery.remainingQuantity} {delivery.itemType.toLowerCase()} · {delivery.shelterId}</span>
                <StatusBadge value={delivery.reallocationRequired ? 'REALLOCATION_REQUIRED' : delivery.status} />
              </button>
            ))}
          </section>}
        </div>
        <aside className={panel} aria-label="Dispatch details">
          {!selection && <p className="text-sm text-slate-600">Select a map marker, request, or delivery to inspect it.</p>}
          {selectedShelter && <><h2 className="font-semibold">{selectedShelter.name}</h2>{requestList(drawerRequests)}</>}
          {selectedCentre && <><h2 className="font-semibold">{selectedCentre.name}</h2>
            {selectedCentre.inventory.filter((row) => !itemFilter || itemFilter === row.itemType).map((row) =>
              <p key={row.itemType} className="text-sm"><strong>{row.itemType}</strong> · {row.available} available · {row.reserved} reserved · {row.pickedUp} in transit · {row.delivered} delivered</p>)}
          </>}
          {selectedVolunteer && <><h2 className="font-semibold">Volunteer {selectedVolunteer.volunteerId}</h2>
            <p className="text-sm">{selectedVolunteer.vehicleType} · Capacity {selectedVolunteer.carryingCapacity} units</p></>}
          {activeRequest && (
            <>
              <h2 className="font-semibold">{requestLabel(activeRequest, snapshot)}</h2>
              <p className="text-xs text-slate-600">{activeRequest.requestId} · {activeRequest.urgency}</p>
              {activeRequest.emergencyReason && <p className="text-sm text-red-800">{activeRequest.emergencyReason}</p>}
              <label className="block text-sm">Requested item <select className={select} value={matchingItem} onChange={(event) => {
                setMatchingItem(event.target.value as ItemType); setMatches(undefined);
              }}>
                {activeRequest.items.filter((item) => item.outstandingQuantity > 0).map((item) =>
                  <option key={item.itemType} value={item.itemType}>{item.itemType} · {item.outstandingQuantity} needed</option>)}
              </select></label>
              {!isDemoSession && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={split} onChange={(event) => setSplit(event.target.checked)} />Include multi-centre matches</label>}
              <button className={primary} disabled={busy} onClick={() => {
                const current = generation.current;
                void run(async () => {
                  const result = await api.recommend(activeRequest.requestId, matchingItem, split);
                  if (generation.current === current) setMatches(result);
                });
              }}>Get recommendations</button>
              {matches?.recommendations.map((entry, index) => <article key={index} className="space-y-2 rounded-lg border border-slate-200 p-3">
                <h3 className="text-sm font-semibold">{entry.allocations[0].centerName} · {entry.allocations[0].allocatedQuantity} units</h3>
                <p className="text-sm">{entry.volunteer.name} · {entry.volunteer.vehicleType}</p>
                <p className="text-xs text-slate-600">{entry.routeEstimate.distanceKm.toFixed(1)} km straight-line estimate</p>
                <dl className="grid grid-cols-2 gap-x-2 text-xs text-slate-600">{Object.entries(entry.scoreBreakdown).map(([key, value]) =>
                  <div key={key}><dt className="inline">{scoreLabels[key] ?? key} </dt><dd className="inline">{Math.round(value * 100)}%</dd></div>)}</dl>
                <div className="flex gap-2">
                  <button className={button} disabled={busy} onClick={() => previewRoute([entry.origin, entry.pickup, entry.destination])}>Preview route</button>
                  <button className={primary} disabled={busy} onClick={() => assign(activeRequest, [entry])}>Approve dispatch</button>
                </div>
              </article>)}
              {matches?.recommendations.length === 0 && <p className="text-sm">No eligible matches are available.</p>}
              {matches && matches.splitRecommendation.length > 0 && <article className={panel}>
                <h3 className="text-sm font-semibold">Multi-centre dispatch</h3>
                {matches.splitRecommendation.map((entry) => <p className="text-sm" key={entry.volunteer.volunteerId}>
                  {entry.allocations[0].centerName} · {entry.allocations[0].allocatedQuantity} units · {entry.volunteer.name} · {entry.routeEstimate.distanceKm.toFixed(1)} km estimated
                </p>)}
                <button className={primary} disabled={busy} onClick={() => assign(activeRequest, matches.splitRecommendation)}>Approve all legs</button>
              </article>}
              {!isDemoSession && <details className="text-sm"><summary className="cursor-pointer font-medium">Override assignment</summary>
                <form className="mt-2 grid gap-2" onSubmit={(event) => override(event, activeRequest)}>
                  <label>Centre <select className={select} name="centre" required><option value="">Select centre</option>{snapshot.centres.map((centre) =>
                    <option value={centre.centerId} key={centre.centerId}>{centre.name}</option>)}</select></label>
                  <label>Volunteer <select className={select} name="volunteer" required><option value="">Select volunteer</option>{snapshot.volunteers.map((volunteer) =>
                    <option key={volunteer.volunteerId} value={volunteer.volunteerId}>{volunteer.volunteerId}</option>)}</select></label>
                  <label>Units <input className={select} name="quantity" type="number" min={1} required /></label>
                  <label>Bundle ID <input className={select} name="bundle" /></label>
                  <label>Override reason <textarea className={`${select} w-full`} name="reason" required maxLength={500} /></label>
                  <button className={primary} disabled={busy}>Assign override</button>
                </form>
              </details>}
              <form className="space-y-2" onSubmit={(event) => {
                event.preventDefault();
                if (!reason.trim()) return;
                void run(async () => { await api.markEmergency(activeRequest.requestId, reason.trim()); await refresh(); setReason(''); setNotice('Emergency priority recorded.'); });
              }}>
                <label className="block text-sm">Emergency reason <textarea className={`${select} w-full`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
                <button className={button} disabled={busy}>Mark emergency</button>
              </form>
              <button className={button} disabled={busy} onClick={() => showAudit(activeRequest.requestId)}>View audit history</button>
            </>
          )}
          {selectedDelivery && (
            <>
              <h2 className="font-semibold">Delivery {selectedDelivery.deliveryId}</h2>
              <StatusBadge value={selectedDelivery.reallocationRequired ? 'REALLOCATION_REQUIRED' : selectedDelivery.status} />
              <p className="text-sm">{selectedDelivery.remainingQuantity} units remaining · Shelter {selectedDelivery.shelterId}</p>
              <p className="text-sm">Volunteer {selectedDelivery.volunteerId}</p>
              <button className={button} disabled={busy || selectedDelivery.route.length < 2} onClick={() => previewRoute(selectedDelivery.route)}>Preview active route</button>
              {selectedDelivery.reallocationRequired && (
                <>
                  {selectedDelivery.hasPendingReceipt && <p className="text-sm text-amber-800">The current shelter must resolve the pending receipt before dispatch can redirect the remainder.</p>}
                  <button className={primary} disabled={busy || selectedDelivery.hasPendingReceipt} onClick={() => {
                    const current = generation.current;
                    void run(async () => {
                      const eligible = await api.destinations(selectedDelivery.deliveryId);
                      if (current !== generation.current) return;
                      setDestinations(eligible);
                      if (!eligible.length) setNotice('No eligible shelter can receive the whole remaining load.');
                    });
                  }}>Find replacement shelters</button>
                  {destinations.length > 0 && <label className="block text-sm">Redirection reason
                    <textarea className={`${select} w-full`} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
                  </label>}
                  {destinations.map((destination) => <div key={destination.requestId} className="space-y-1 rounded border p-2 text-sm">
                    <p>{destination.shelterName} · {destination.urgency} · {destination.distanceKm.toFixed(1)} km estimated</p>
                    <button className={button} disabled={busy || !reason.trim()} onClick={() =>
                      reassign(selectedDelivery, { requestId: destination.requestId })}>Redirect remaining load</button>
                  </div>)}
                </>
              )}
              {!isDemoSession && selectedDelivery.status !== 'IN_TRANSIT' && <form className="grid gap-2" onSubmit={(event) => {
                event.preventDefault();
                reassign(selectedDelivery, { volunteerId });
              }}>
                <label className="block text-sm">New volunteer <select className={select} required value={volunteerId} onChange={(event) => setVolunteerId(event.target.value)}>
                  <option value="">Select volunteer</option>{snapshot.volunteers.map((volunteer) => <option key={volunteer.volunteerId}>{volunteer.volunteerId}</option>)}
                </select></label>
                <label className="block text-sm">Reassignment reason <textarea className={`${select} w-full`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
                <button className={button} disabled={busy}>Change volunteer</button>
              </form>}
              <button className={button} disabled={busy} onClick={() => showAudit(selectedDelivery.requestId)}>View audit history</button>
            </>
          )}
          {audit.length > 0 && <ol className="space-y-2">{audit.map((event) => <li key={event.eventId} className="border-t border-slate-200 pt-2 text-xs">
            <strong>{event.action.replaceAll('_', ' ')}</strong> · {new Date(event.createdAt).toLocaleString()}<br />{event.reason} · {event.actorId}
          </li>)}</ol>}
        </aside>
      </div>
    </div>
  );
}
