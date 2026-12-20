import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import type { Delivery, DeliveryStop, TaskOffer } from '../../types/domain';
import type { MapPin } from '../admin/CommandMap';

function MapUnavailable({ onUnavailable }: { onUnavailable?: () => void }) {
  useEffect(() => { onUnavailable?.(); }, [onUnavailable]);
  const { t } = useTranslation();
  return <p role="status" className="rounded-xl border border-border p-4 text-sm">{t('Map unavailable. Delivery details are still available.')}</p>;
}

const DeliveryMap = lazy(() => import('../admin/CommandMap').then(
  ({ CommandMap }) => ({ default: CommandMap }),
  () => ({ default: MapUnavailable }),
));

function MapPreview({ pins, selected, pickup, dropoff, compact, onUnavailable }: {
  pins: MapPin[];
  selected: Pick<MapPin, 'id' | 'kind'> | null;
  pickup?: DeliveryStop;
  dropoff?: DeliveryStop;
  compact?: boolean;
  onUnavailable?: () => void;
}) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState(false);
  const reportFailure = useCallback(() => {
    setUnavailable(true);
    onUnavailable?.();
  }, [onUnavailable]);
  if (unavailable) return <MapUnavailable />;
  const preview = pickup && dropoff;
  return (
    <Suspense fallback={<p role="status">{t('Loading map…')}</p>}>
      <DeliveryMap pins={pins} selected={selected} onUnavailable={reportFailure} compact={compact} fitPreview
        lines={preview ? [{ points: [pickup, dropoff].map(({ location }) => [location.latitude, location.longitude]), estimated: true, selected: true }] : []} />
      {preview && <p className="pt-2 text-xs text-muted-foreground">{t('Straight-line preview. Open Google Maps for road directions.')}</p>}
    </Suspense>
  );
}

const offerKey = (offer: TaskOffer) => `${offer.centerId}:${offer.requestId}:${offer.itemType}`;
const noAction = () => {};

export function VolunteerOffers({ offers, busy, claim, loadMore }: {
  offers: TaskOffer[];
  busy: boolean;
  claim: (offer: TaskOffer) => void;
  loadMore?: () => void;
}) {
  const { t } = useTranslation();
  const mapPanel = useRef<HTMLDivElement>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const reportMapFailure = useCallback(() => setMapFailed(true), []);
  const [mode, setMode] = useState<'map' | 'list'>('map');
  const [centreId, setCentreId] = useState<string>();
  const [selection, setSelection] = useState<string>();
  const selected = offers.find((offer) => offerKey(offer) === selection);
  const filtered = offers.filter((offer) => offer.centerId === centreId);

  const centres = new Map(offers.filter(({ pickupStop }) => pickupStop).map((offer) => [offer.centerId, offer]));
  const pins: MapPin[] = Array.from(centres.values(), ({ centerId, pickupStop }) => ({
    id: centerId, kind: 'centre', label: pickupStop!.name, location: pickupStop!.location,
    select: () => {
      setCentreId(centerId);
      setSelection(undefined);
    },
  }));
  if (selected?.dropoffStop) pins.push({
    id: selected.shelterId, kind: 'shelter', label: selected.dropoffStop.name, location: selected.dropoffStop.location,
    select: noAction,
  });

  const mapAvailable = pins.length > 0 && !mapFailed;
  const mapMode = mode === 'map' && mapAvailable;
  const showSelection = Boolean(selected || filtered.length);

  return (
    <>
      {mapAvailable && <div className="flex gap-2 lg:hidden">
        <Button type="button" variant={mapMode ? 'default' : 'outline'} aria-pressed={mapMode} onClick={() => setMode('map')}>{t('Map')}</Button>
        <Button type="button" variant={mapMode ? 'outline' : 'default'} aria-pressed={!mapMode} onClick={() => setMode('list')}>{t('List')}</Button>
      </div>}
      {!mapAvailable && (mapFailed ? <MapUnavailable /> : offers.length > 0 &&
        <p className="text-sm text-muted-foreground">{t('No pickup locations to show yet.')}</p>)}
      <div className={`grid min-w-0 gap-4 ${mapAvailable ? 'lg:grid-cols-[minmax(0,1.4fr)_minmax(20rem,1fr)] lg:items-start' : ''}`}>
        {mapAvailable && <div ref={mapPanel} className={mapMode ? undefined : 'hidden lg:block'}>
          <MapPreview pins={pins} pickup={selected?.pickupStop} dropoff={selected?.dropoffStop}
            onUnavailable={reportMapFailure}
            selected={selected || filtered.length ? { id: selected?.centerId ?? centreId!, kind: 'centre' } : null} />
        </div>}
        {mapMode && !showSelection && <p className="rounded-xl border border-border bg-card p-4 text-sm lg:hidden">
          {t('Tap a pickup pin to see its deliveries, or choose List to browse all offers.')}
        </p>}
        <div className={`min-w-0 flex-col gap-3 lg:h-[clamp(19rem,55vh,36rem)] ${mapMode && !showSelection ? 'hidden lg:flex' : 'flex'}`}>
          {filtered.length > 0 && mapAvailable &&
            <div className={`shrink-0 ${mapMode ? '' : 'hidden lg:block'}`}>
              <Button variant="outline" onClick={() => { setCentreId(undefined); setSelection(undefined); }}>{t('Show all pickups')}</Button>
            </div>}
          <div role="region" aria-label={t('Available deliveries')} tabIndex={0}
            className={`min-h-0 space-y-3 rounded-xl lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-2 lg:[scrollbar-gutter:stable] ${mapMode ? 'max-h-[min(40dvh,22rem)] overflow-y-auto overscroll-contain lg:max-h-none' : ''}`}>
            {offers.map((offer) => {
              const showOnDesktop = !mapAvailable || !filtered.length || offer.centerId === centreId;
              const showOnMobile = !mapMode || (selected ? selected === offer : offer.centerId === centreId);
              if (!showOnDesktop && !showOnMobile) return null;
              const visibility = showOnDesktop ? (showOnMobile ? '' : 'hidden lg:block') : 'lg:hidden';
              return (
                <article key={offerKey(offer)} className={`rounded-xl border bg-card p-4 ${selected === offer ? 'border-primary' : 'border-border'} ${visibility}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold">{offer.quantity} × {t(offer.itemType)}</h3><StatusBadge value={offer.urgency} />
                  </div>
                  <p className="mt-2 text-sm"><strong>{t('Pick up')}</strong> · {offer.centerName}</p>
                  <p className="text-sm"><strong>{t('Drop off')}</strong> · {offer.shelterName}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {mapAvailable && (offer.pickupStop || offer.dropoffStop) && <Button variant="outline" aria-pressed={selected === offer} onClick={() => {
                      if (centreId && centreId !== offer.centerId) setCentreId(undefined);
                      setSelection(offerKey(offer));
                      setMode('map');
                      requestAnimationFrame(() => mapPanel.current?.scrollIntoView({ block: 'nearest' }));
                    }}>{t('Show on map')}</Button>}
                    <Button disabled={busy} onClick={() => claim(offer)}>{t('Take this delivery')} <ArrowRight aria-hidden /></Button>
                  </div>
                </article>
              );
            })}
            {!offers.length && !loadMore && <p className="text-sm text-muted-foreground">{t('There are no pickups available for you right now.')}</p>}
          </div>
          {loadMore && <div className={`shrink-0 ${mapMode ? 'hidden lg:block' : ''}`}>
            <Button variant="outline" disabled={busy} onClick={loadMore}>{t('Load more pickups')}</Button>
          </div>}
        </div>
      </div>
    </>
  );
}

export const VolunteerDeliveryRoute = memo(function VolunteerDeliveryRoute({ task, pickupExpired }: {
  task: Delivery;
  pickupExpired?: boolean;
}) {
  const { t } = useTranslation();
  const { pickupStop, status } = task;
  const dropoffStop = task.reallocationRequired ? undefined : task.dropoffStop;
  const toPickup = ['ASSIGNED', 'PICKUP_PENDING'].includes(status) && !(pickupExpired ?? (Date.parse(task.expiresAt) <= Date.now()));
  const next = toPickup ? pickupStop : status === 'IN_TRANSIT' && !task.pendingReceipt ? dropoffStop : undefined;
  const pins: MapPin[] = [];
  if (pickupStop) pins.push({ id: task.centerId, kind: 'centre', label: pickupStop.name, location: pickupStop.location, select: noAction });
  if (dropoffStop) pins.push({ id: task.shelterId, kind: 'shelter', label: dropoffStop.name, location: dropoffStop.location, select: noAction });
  const directions = next && new URLSearchParams({
    api: '1', destination: `${next.location.latitude},${next.location.longitude}`, dir_action: 'navigate',
  });
  return (
    <div className="space-y-3">
      {pins.length > 0 && <MapPreview key={`${task.centerId}:${dropoffStop ? task.shelterId : ''}`} pins={pins} compact
        pickup={pickupStop} dropoff={dropoffStop} selected={next ? { id: toPickup ? task.centerId : task.shelterId, kind: toPickup ? 'centre' : 'shelter' } : null} />}
      {directions && <Button asChild variant="outline">
        <a href={`https://www.google.com/maps/dir/?${directions}`} target="_blank" rel="noopener noreferrer">
          {t(toPickup ? 'Directions to pickup' : 'Directions to shelter')} <ExternalLink aria-hidden />
        </a>
      </Button>}
    </div>
  );
});
