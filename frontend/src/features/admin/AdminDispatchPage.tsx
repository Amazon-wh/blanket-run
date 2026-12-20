import { mapLayers } from './mapLayers';
import { Dialog } from '../../components/ui/dialog';
import { SectionTitle, StatStrip } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { Localized } from '../../locales/i18n';
import { useTranslation } from 'react-i18next';
import { getHeatmap } from '../../services/analyticsService';
import { OperationsAlerts } from './OperationsAlerts';
import { Map as MapIcon, ClipboardList, Boxes, Truck, SlidersHorizontal, ChevronDown, RefreshCw, Route, Check, History, X } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, useId } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge, statusLabel } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import {
  adminApi, type Assignment, type AuditEvent, type Destination, type MapDelivery,
  type MapRequest, type MapSnapshot, type Match, type Recommendation, type RoutePreview,
} from '../../services/adminService';
import { dispatchError } from '../../services/dispatchService';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import type { GeoPoint, ItemType } from '../../types/domain';
import type { MapPin } from './CommandMap';

const CommandMap = lazy(() => import('./CommandMap').then(({ CommandMap }) => ({ default: CommandMap })));

const select = 'min-w-0 max-w-full rounded-md border border-input bg-card px-2 py-1.5 text-sm';
function MapSelect({ label, hint, value, onChange, children }: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return <div className="min-w-0 space-y-1">
    <label htmlFor={id} className="block text-sm font-bold">{label}</label>
    <select id={id} aria-describedby={`${id}-hint`} value={value}
      onChange={(event) => onChange(event.target.value)} className="block w-full">
      {children}
    </select>
    <p id={`${id}-hint`} className="text-sm text-muted-foreground">{hint}</p>
  </div>;
}

const mapSticker = 'sticker-surface';
const panel = 'paper-panel space-y-3 p-4';
const empty: MapSnapshot = { centres: [], shelters: [], volunteers: [], requests: [], activeDeliveries: [] };
const scoreLabels: Record<string, string> = { deliveryFeasibility: 'Feasibility', urgency: 'Urgency', stockSuitability: 'Stock', volunteerSuitability: 'Capacity' };
type Selection = { kind: MapPin['kind'] | 'request'; id: string };
type Mode = 'map' | 'requests' | 'inventory' | 'deliveries';

const inspectorHint = {
  map: { title: 'Explore the map', icon: MapIcon, description: 'Select a marker to see details for that place or delivery.' },
  requests: { title: 'Choose a request', icon: ClipboardList, description: 'Select a request to see what the shelter needs and review delivery options.' },
  inventory: { title: 'Choose a collection centre', icon: Boxes, description: 'Select a centre to see available, reserved, and delivered stock.' },
  deliveries: { title: 'Choose a delivery', icon: Truck, description: 'Select a delivery to see its current status and available actions.' },
} as const;


function stopPoints(points: GeoPoint[]): Array<[number, number]> {
  return points.map(({ latitude, longitude }) => [latitude, longitude]);
}

function requestLabel(request: MapRequest, snapshot: MapSnapshot) {
  return snapshot.shelters.find((shelter) => shelter.shelterId === request.shelterId)?.name ?? request.shelterId;
}

export function AdminDispatchPage({ mode = 'map' }: { mode?: Mode }) {
  const { t } = useTranslation();
  const [search] = useSearchParams();
  const openedFromOverview = useRef<string | undefined>(undefined);
  const [heatmapMode, setHeatmapMode] = useState<'off' | 'supply' | 'demand'>('off');
  const [heatmapData, setHeatmapData] = useState<Awaited<ReturnType<typeof getHeatmap>>>();
  const [heatmapError, setHeatmapError] = useState(false);
  const [heatmapRevision, setHeatmapRevision] = useState(0);
  const { isDemoSession } = useAuth();
  useRealtimeRefresh(() => setHeatmapRevision((value) => value + 1),
    ['heatmap.updated', 'inventory.updated', 'request.created', 'request.updated', 'emergency.created']);
  useEffect(() => {
    if (mode !== 'map' || isDemoSession || heatmapMode === 'off') return;
    let current = true;
    setHeatmapError(false);
    void getHeatmap().then((data) => {
      if (current) setHeatmapData(data);
    }).catch(() => { if (current) setHeatmapError(true); });
    return () => { current = false; };
  }, [mode, isDemoSession, heatmapMode, heatmapRevision]);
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
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 79.99rem)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 79.99rem)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  function closeInspector() {
    generation.current += 1;
    setSelection(null);
    setRoute(undefined);
  }

  const snapshotRequest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++snapshotRequest.current;
    const next = await api.snapshot();
    if (request === snapshotRequest.current) setSnapshot(next);
  }, [api]);
  useRealtimeRefresh(() => {
    void refresh().catch((err: unknown) => setError(dispatchError(err)));
  }, [
    'inventory.updated', 'request.created', 'request.updated', 'delivery.assigned',
    'delivery.status', 'emergency.created', 'volunteer.updated', 'shelter.updated',
  ]);
  useEffect(() => {
    let cancelled = false;
    void refresh()
      .catch((err: unknown) => { if (!cancelled) setError(dispatchError(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; snapshotRequest.current += 1; };
  }, [refresh]);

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

  useEffect(() => {
    const requestId = mode === 'requests' ? search.get('request') : null;
    const deliveryId = mode === 'deliveries' ? search.get('delivery') : null;
    const id = requestId ?? deliveryId;
    if (!id || openedFromOverview.current === id) return;
    if (requestId) {
      const request = snapshot.requests.find((entry) => entry.requestId === requestId);
      if (!request) return;
      open('request', requestId, request.items.find((item) => item.outstandingQuantity > 0)?.itemType);
    } else if (deliveryId && snapshot.activeDeliveries.some((entry) => entry.deliveryId === deliveryId)) {
      open('delivery', deliveryId);
    } else return;
    openedFromOverview.current = id;
  }, [mode, search, snapshot]);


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

  const requestList = (items: MapRequest[], showShelter = true) => items.length ? items.map((request) => (
    <Button variant="outline" key={request.requestId} className="h-auto w-full flex-wrap justify-between text-left whitespace-normal"
      onClick={() => open('request', request.requestId, request.items.find((item) => item.outstandingQuantity > 0)?.itemType)}>
      <span className="min-w-0 wrap-anywhere">
        {showShelter && `${requestLabel(request, snapshot)} · `}
        {request.items.filter((line) => line.outstandingQuantity > 0).map((line) =>
          t(line.itemType === 'BLANKET' ? 'Blanket quantity' : 'Jacket quantity', { count: line.outstandingQuantity })
        ).join(', ')}
      </span>
      <StatusBadge value={request.urgency} />
    </Button>
  )) : <p className="text-sm text-muted-foreground">{t('No open requests match these filters.')}</p>;

  const detailCard = `${mapSticker} min-w-0 space-y-2 p-3`;
  const details = <>
    {!selection && (
      <WorkflowSticker variant="selection" title={inspectorHint[mode].title} icon={inspectorHint[mode].icon}>
        <p className="text-sm leading-relaxed">{t(inspectorHint[mode].description)}</p>
      </WorkflowSticker>
    )}
    {selection && !activeRequest && !selectedCentre && !selectedDelivery && !selectedShelter && !selectedVolunteer &&
      <p role="status">{t('This record is no longer in the active list.')}</p>}
    {selection && error && <p role="alert" className="rounded-xl bg-clay p-3">{error}</p>}
    {selection && notice && <p role="status" className="rounded-xl bg-mint p-3">{notice}</p>}
    {route && <p role="status" className={`${detailCard} bg-sky`}>{route.estimate.totalDistanceKm.toFixed(1)} km · {Math.ceil(route.estimate.totalDurationMinutes)} min · {t(route.estimate.source === 'AMAZON_LOCATION' ? 'Amazon Location' : 'Straight-line estimate')}</p>}
    {selectedShelter && <section className={`${detailCard} bg-clay`}>
      <h2 className="font-semibold">{selectedShelter.name}</h2>
      {requestList(drawerRequests, false)}
    </section>}
    {selectedCentre && <>
      <h2 className={`${detailCard} bg-sky font-semibold`}>{selectedCentre.name}</h2>
      {selectedCentre.inventory.filter((row) => !itemFilter || itemFilter === row.itemType).map((row) =>
        <section key={row.itemType} className={`${detailCard} bg-card`}>
          <h3 className="font-bold">{t(row.itemType)}</h3>
          <StatStrip values={[
            { label: 'Ready to send', value: row.available },
            { label: 'Set aside', value: row.reserved, tone: 'accent' },
            { label: 'On the way', value: row.pickedUp, tone: 'sky' },
            { label: 'Delivered', value: row.delivered, tone: 'clay' },
          ]} />
        </section>)}
    </>}
    {selectedVolunteer && <section className={`${detailCard} bg-sky`}>
      <h2 className="font-semibold">Volunteer {selectedVolunteer.volunteerId}</h2>
      <p className="text-sm">{selectedVolunteer.vehicleType} · Capacity {selectedVolunteer.carryingCapacity} units</p>
    </section>}
    {activeRequest && (
      <>
        <section className={`${detailCard} bg-clay`}>
          <h2 className="font-semibold">{requestLabel(activeRequest, snapshot)}</h2>
          <p className="text-xs text-muted-foreground">{activeRequest.requestId} · {activeRequest.urgency}</p>
          {activeRequest.emergencyReason && <p className="text-sm text-red-800">{activeRequest.emergencyReason}</p>}
        </section>
        <div className={`${detailCard} bg-card`}>
          <label className="block text-sm">Requested item <select className={select} value={matchingItem} onChange={(event) => {
            setMatchingItem(event.target.value as ItemType); setMatches(undefined);
          }}>
            {activeRequest.items.filter((item) => item.outstandingQuantity > 0).map((item) =>
              <option key={item.itemType} value={item.itemType}>{item.itemType} · {item.outstandingQuantity} needed</option>)}
          </select></label>
          {!isDemoSession && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={split} onChange={(event) => setSplit(event.target.checked)} />Include multi-centre matches</label>}
          <Button disabled={busy} onClick={() => {
            const current = generation.current;
            void run(async () => {
              const result = await api.recommend(activeRequest.requestId, matchingItem, split);
              if (generation.current === current) setMatches(result);
            });
          }}>Get recommendations</Button>
        </div>
        {matches?.recommendations.map((entry, index) => <article key={index} className={`${detailCard} bg-card`}>
          <h3 className="text-sm font-semibold">{entry.allocations[0].centerName} · {entry.allocations[0].allocatedQuantity} units</h3>
          <p className="text-sm">{entry.volunteer.name} · {entry.volunteer.vehicleType}</p>
          <p className="text-xs text-muted-foreground">{entry.routeEstimate.distanceKm.toFixed(1)} km straight-line estimate</p>
          <dl className="grid grid-cols-2 gap-x-2 text-xs text-muted-foreground">{Object.entries(entry.scoreBreakdown).map(([key, value]) =>
            <div key={key}><dt className="inline">{scoreLabels[key] ?? key} </dt><dd className="inline">{Math.round(value * 100)}%</dd></div>)}</dl>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => previewRoute([entry.origin, entry.pickup, entry.destination])}><Route aria-hidden /> Preview route</Button>
            <Button disabled={busy} onClick={() => assign(activeRequest, [entry])}><Check aria-hidden /> Approve dispatch</Button>
          </div>
        </article>)}
        {matches?.recommendations.length === 0 && <p className="text-sm">No eligible matches are available.</p>}
        {matches && matches.splitRecommendation.length > 0 && <article className={`${detailCard} bg-card`}>
          <h3 className="text-sm font-semibold">Multi-centre dispatch</h3>
          {matches.splitRecommendation.map((entry) => <p className="text-sm" key={entry.volunteer.volunteerId}>
            {entry.allocations[0].centerName} · {entry.allocations[0].allocatedQuantity} units · {entry.volunteer.name} · {entry.routeEstimate.distanceKm.toFixed(1)} km estimated
          </p>)}
          <Button disabled={busy} onClick={() => assign(activeRequest, matches.splitRecommendation)}>Approve all legs</Button>
        </article>}
        {!isDemoSession && <details className={`${detailCard} bg-card text-sm`}><summary className="cursor-pointer font-medium">Override assignment</summary>
          <form className="mt-2 grid gap-2" onSubmit={(event) => override(event, activeRequest)}>
            <label><Localized text="Centre" /> <select className={select} name="centre" required><option value="">Select centre</option>{snapshot.centres.map((centre) =>
              <option value={centre.centerId} key={centre.centerId}>{centre.name}</option>)}</select></label>
            <label><Localized text="Volunteer" /> <select className={select} name="volunteer" required><option value="">Select volunteer</option>{snapshot.volunteers.map((volunteer) =>
              <option key={volunteer.volunteerId} value={volunteer.volunteerId}>{volunteer.volunteerId}</option>)}</select></label>
            <label>Units <input className={select} name="quantity" type="number" min={1} required /></label>
            <label>Bundle ID <input className={select} name="bundle" /></label>
            <label>Override reason <textarea className={`${select} w-full`} name="reason" required maxLength={500} /></label>
            <Button disabled={busy}>Assign override</Button>
          </form>
        </details>}
        <form className={`${detailCard} bg-card`} onSubmit={(event) => {
          event.preventDefault();
          if (!reason.trim()) return;
          void run(async () => { await api.markEmergency(activeRequest.requestId, reason.trim()); await refresh(); setReason(''); setNotice('Emergency priority recorded.'); });
        }}>
          <label className="block text-sm">Emergency reason <textarea className={`${select} w-full`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <Button variant="outline" disabled={busy}>Mark emergency</Button>
        </form>
        <Button variant="outline" disabled={busy} onClick={() => showAudit(activeRequest.requestId)}><History aria-hidden /> View audit history</Button>
      </>
    )}
    {selectedDelivery && (
      <>
        <section className={`${detailCard} bg-accent/50`}>
          <h2 className="font-semibold">Delivery {selectedDelivery.deliveryId}</h2>
          <StatusBadge value={selectedDelivery.reallocationRequired ? 'REALLOCATION_REQUIRED' : selectedDelivery.status} />
          <p className="text-sm">{selectedDelivery.remainingQuantity} units remaining · Shelter {selectedDelivery.shelterId}</p>
          <p className="text-sm">Volunteer {selectedDelivery.volunteerId}</p>
          <Button variant="outline" disabled={busy || selectedDelivery.route.length < 2} onClick={() => previewRoute(selectedDelivery.route)}><Route aria-hidden /> Preview active route</Button>
        </section>
        {selectedDelivery.reallocationRequired && (
          <>
            {selectedDelivery.hasPendingReceipt && <p className="text-sm text-amber-800">The current shelter must resolve the pending receipt before dispatch can redirect the remainder.</p>}
            <Button disabled={busy || selectedDelivery.hasPendingReceipt} onClick={() => {
              const current = generation.current;
              void run(async () => {
                const eligible = await api.destinations(selectedDelivery.deliveryId);
                if (current !== generation.current) return;
                setDestinations(eligible);
                if (!eligible.length) setNotice('No eligible shelter can receive the whole remaining load.');
              });
            }}>Find replacement shelters</Button>
            {destinations.length > 0 && <label className="block text-sm">Redirection reason
              <textarea className={`${select} w-full`} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>}
            {destinations.map((destination) => <div key={destination.requestId} className={`${detailCard} bg-card text-sm`}>
              <p>{destination.shelterName} · {destination.urgency} · {destination.distanceKm.toFixed(1)} km estimated</p>
              <Button variant="outline" disabled={busy || !reason.trim()} onClick={() =>
                reassign(selectedDelivery, { requestId: destination.requestId })}>Redirect remaining load</Button>
            </div>)}
          </>
        )}
        {!isDemoSession && selectedDelivery.status !== 'IN_TRANSIT' && <form className={`${detailCard} bg-card grid gap-2`} onSubmit={(event) => {
          event.preventDefault();
          reassign(selectedDelivery, { volunteerId });
        }}>
          <label className="block text-sm">New volunteer <select className={select} required value={volunteerId} onChange={(event) => setVolunteerId(event.target.value)}>
            <option value="">Select volunteer</option>{snapshot.volunteers.map((volunteer) => <option key={volunteer.volunteerId}>{volunteer.volunteerId}</option>)}
          </select></label>
          <label className="block text-sm">Reassignment reason <textarea className={`${select} w-full`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <Button variant="outline" disabled={busy}>Change volunteer</Button>
        </form>}
        <Button variant="outline" disabled={busy} onClick={() => showAudit(selectedDelivery.requestId)}><History aria-hidden /> View audit history</Button>
      </>
    )}
    {audit.length > 0 && <ol className={`${detailCard} bg-card`}>{audit.map((event) => <li key={event.eventId} className="border-t border-slate-200 pt-2 text-xs">
      <strong>{event.action.replaceAll('_', ' ')}</strong> · {new Date(event.createdAt).toLocaleString()}<br />{event.reason} · {event.actorId}
    </li>)}</ol>}
  </>;

  const inspectorContent = selectedShelter ? <div className="min-w-0 space-y-3 wrap-anywhere">{details}</div> : selection ? (
    <div className={`${mapSticker} min-w-0 space-y-3 wrap-anywhere bg-mint/70 p-3 sm:p-4`}>
      {details}
    </div>
  ) : details;

  return (
    <div className="space-y-4">
      <DataModeBanner useMock={isDemoSession} />
      {mode === 'map' && !isDemoSession && <OperationsAlerts deliveries={snapshot.activeDeliveries} />}
      <PageIntro
        title={mode === 'map' ? 'Delivery map' : mode === 'requests' ? 'Shelter requests' : mode === 'inventory' ? 'Stock by centre' : 'Active deliveries'}
        description={mode === 'map' ? 'See where supplies are, which shelters need them, and where deliveries are going.' : mode === 'requests' ? 'Review what shelters need and organise deliveries.' : mode === 'inventory' ? 'Choose a collection centre to see what it has in stock.' : 'Check where each delivery is headed and what still needs to arrive.'}
        icon={mode === 'map' ? MapIcon : mode === 'requests' ? ClipboardList : mode === 'inventory' ? Boxes : Truck}
        action={<div className="flex flex-wrap gap-2">
          {mode !== 'map' && <Button variant="outline" asChild><Link to="/admin/map"><MapIcon aria-hidden /> <Localized text="Delivery map" /></Link></Button>}
          <Button variant="outline" iconOnly aria-label={t('Refresh operations')} title={t('Refresh operations')} disabled={busy} onClick={() => void run(refresh)}><RefreshCw aria-hidden /></Button>
        </div>}
      />
      {loading && <p role="status">Loading operations…</p>}
      {error && !selection && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && !selection && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {mode === 'inventory' && <StatStrip values={[
        { label: 'Ready to send', value: loading ? '—' : totals.available },
        { label: 'Set aside', value: loading ? '—' : totals.reserved, tone: 'accent' },
        { label: 'On the way', value: loading ? '—' : totals.pickedUp, tone: 'sky' },
        { label: 'Delivered', value: loading ? '—' : totals.delivered, tone: 'clay' },
      ]} />}
      {mode !== 'map' && <details key={mode} className="paper-panel px-4" open>
        <summary className="flex min-h-11 list-none items-center gap-2 text-sm font-bold"><SlidersHorizontal className="size-4" aria-hidden />{t('Filters')}</summary>
      <div className="grid gap-3 pb-3 sm:flex sm:flex-wrap sm:items-end">
        <label className="text-sm"><Localized text="Item" /> <select className={`${select} block w-full sm:w-auto`} value={itemFilter} onChange={(event) => setItemFilter(event.target.value as ItemType | '')}>
          <option value="">{t('All items')}</option><option value="BLANKET"><Localized text="Blankets" /></option><option value="JACKET"><Localized text="Jackets" /></option>
        </select></label>
        {mode !== 'inventory' && <label className="text-sm"><Localized text="Urgency" /> <select className={`${select} block w-full sm:w-auto`} value={urgency} onChange={(event) => setUrgency(event.target.value)}>
          <option value="">{t('All priorities')}</option>{['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((item) => <option key={item} value={item}>{t(statusLabel(item))}</option>)}
        </select></label>}
        {mode === 'deliveries' && <label className="text-sm">{t('Delivery status')} <select className={`${select} block w-full sm:w-auto`} value={deliveryStatus} onChange={(event) => setDeliveryStatus(event.target.value)}>
          <option value="">{t('All active stages')}</option>{['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].map((status) => <option key={status} value={status}>{t(statusLabel(status))}</option>)}
        </select></label>}
      </div>
      </details>}
      <div className="work-grid">
        <div className="min-w-0 space-y-3">
          {mode === 'map' && (
            <section className={`${mapSticker} space-y-4 bg-sky p-3 sm:p-4`} aria-label={t('Delivery map')}>
              {heatmapMode !== 'off' && heatmapError && <p role="alert">{t('Unable to load map shading.')}</p>}
              <Suspense fallback={<div role="status" className="h-[clamp(19rem,55vh,36rem)] rounded-2xl border-2 border-border bg-mint p-4">{t('Loading map…')}</div>}>
                <CommandMap pins={pins} lines={lines} selected={selection && selection.kind !== 'request' ? { kind: selection.kind, id: selection.id } : null}
                  heatmap={!isDemoSession && heatmapMode !== 'off' && heatmapData
                    ? { mode: heatmapMode, buckets: heatmapData[heatmapMode] } : undefined} />
              </Suspense>
              <details className="group rounded-xl bg-card px-3">
                <summary className="flex min-h-11 items-center gap-2 font-semibold">
                  <SlidersHorizontal className="size-4" aria-hidden />
                  {t('Map filters and layers')}
                  <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden />
                </summary>
                <div className="space-y-3 pb-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <MapSelect label={t('Supply item')} hint={t('Filters centre stock, requests, and deliveries.')} value={itemFilter}
                      onChange={(value) => setItemFilter(value as ItemType | '')}>
                      <option value="">{t('All items')}</option><option value="BLANKET">{t('Blankets')}</option><option value="JACKET">{t('Jackets')}</option>
                    </MapSelect>
                    <MapSelect label={t('Request priority')} hint={t('Filters shelter requests and deliveries by urgency.')} value={urgency} onChange={setUrgency}>
                      <option value="">{t('All priorities')}</option>{['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((item) => <option key={item} value={item}>{t(statusLabel(item))}</option>)}
                    </MapSelect>
                    <MapSelect label={t('Delivery status')} hint={t('Shows active deliveries at the stage you choose.')} value={deliveryStatus} onChange={setDeliveryStatus}>
                      <option value="">{t('All active stages')}</option>{['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].map((status) => <option key={status} value={status}>{t(statusLabel(status))}</option>)}
                    </MapSelect>
                  </div>
                  <fieldset className={`${mapSticker} min-w-0 bg-mint px-3 pb-3 text-sm`}>
                    <legend className="rounded-lg bg-card px-2 py-0.5 font-display font-semibold">{t('Show on the map')}</legend>
                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(mapLayers) as MapPin['kind'][]).map((kind) => {
                        const { icon: Icon, label, tone } = mapLayers[kind];
                        return <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[0.55rem_0.9rem_0.9rem_0.9rem] border-2 border-card bg-background px-2 font-semibold shadow-[1px_2px_0_#24342d25]">
                          <input type="checkbox" checked={layers[kind]} onChange={() => setLayers((previous) => ({ ...previous, [kind]: !previous[kind] }))} />
                          <span className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ backgroundColor: tone }} aria-hidden>
                            <Icon className="size-4" />
                          </span>
                          {t(label)}
                        </label>;
                      })}
                    </div>
                  </fieldset>
                  {!isDemoSession && <div className={`${mapSticker} max-w-sm bg-card/80 p-3`}>
                    <MapSelect label={t('Map shading')} hint={t('Darker areas show higher quantities.')} value={heatmapMode}
                      onChange={(value) => setHeatmapMode(value as typeof heatmapMode)}>
                      <option value="off">{t('No shading')}</option>
                      <option value="supply">{t('Available stock')}</option>
                      <option value="demand">{t('Unmet shelter needs')}</option>
                    </MapSelect>
                  </div>}
                </div>
              </details>
              <p className="text-sm text-muted-foreground">{t('Dashed lines show straight-line route estimates.')}</p>
            </section>
          )}
          {(mode === 'map' || mode === 'requests') && <section aria-label="Open requests" className={mode === 'map' ? `${mapSticker} space-y-3 bg-clay/75 p-4` : panel}><SectionTitle title="Open shelter requests" description="Open a request to review what the shelter needs and find a delivery option." />{requestList(requests)}</section>}
          {mode === 'inventory' && <section className={panel}>
            <SectionTitle title="Collection centres" />
            {snapshot.centres.filter((centre) => !itemFilter || centre.inventory.some((line) => line.itemType === itemFilter)).map((centre) => (
              <Button variant="outline" key={centre.centerId} className="min-h-14 w-full flex-wrap justify-between text-left" onClick={() => open('centre', centre.centerId)}>
                <span>{centre.name}</span>
                <span>{centre.inventory.filter((line) => !itemFilter || line.itemType === itemFilter).reduce((sum, line) => sum + line.available, 0)} {t('ready to send')}</span>
              </Button>
            ))}
          </section>}
          {(mode === 'map' || mode === 'deliveries') && <section className={mode === 'map' ? `${mapSticker} space-y-3 bg-mint p-4` : panel} aria-label="Active deliveries">
            <SectionTitle title="Active deliveries" description="Open a delivery to preview its route or review its next step." />
            {deliveries.length === 0 && <p className="text-sm text-muted-foreground">No active deliveries match these filters.</p>}
            {deliveries.map((delivery) => (
              <Button variant="outline" className="h-auto w-full flex-wrap justify-between text-left" key={delivery.deliveryId} onClick={() => open('delivery', delivery.deliveryId)}>
                <span>{delivery.remainingQuantity} {delivery.itemType.toLowerCase()} · {delivery.shelterId}</span>
                <StatusBadge value={delivery.reallocationRequired ? 'REALLOCATION_REQUIRED' : delivery.status} />
              </Button>
            ))}
          </section>}
        </div>
        {!compact && <aside className={`work-rail min-w-0 p-4 ${mode === 'map' ? `${mapSticker} bg-card` : 'paper-panel'}`} aria-label={t('Dispatch details')}>
          <SectionTitle title="Dispatch details" action={selection && <Button type="button" variant="ghost" iconOnly aria-label={t('Close details')} onClick={closeInspector}><X aria-hidden /></Button>} />
          {inspectorContent}
        </aside>}
        {compact && <Dialog open={Boolean(selection)} busy={busy} placement="bottom" onClose={closeInspector} title={t('Dispatch details')} description={t('Review the selected record and choose what to do next.')}>
          {inspectorContent}
        </Dialog>}

      </div>
    </div>
  );
}
