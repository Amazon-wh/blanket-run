import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Search } from 'lucide-react';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/surfaces';
import { searchPickupLocations, type PickupSearchResult } from '../../services/logisticsService';

export type PickupSelection = PickupSearchResult;
const patna: L.LatLngTuple = [25.5941, 85.1376];
const toLatLng = ({ location }: PickupSelection): L.LatLngTuple => [location.latitude, location.longitude];

setWorkerUrl(workerUrl);

export function PickupLocationPicker({ value, onChange, useMock }: {
  value: PickupSelection | null;
  onChange: (location: PickupSelection | null) => void;
  useMock: boolean;
}) {
  const { t, i18n } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const initialValue = useRef(value);
  const listener = useRef(onChange);
  const searchVersion = useRef(0);
  const [draft, setDraft] = useState(value);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickupSearchResult[]>([]);
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle');

  useEffect(() => { listener.current = onChange; }, [onChange]);
  useEffect(() => {
    if (!host.current) return;
    const initial = initialValue.current;
    const instance = L.map(host.current, { scrollWheelZoom: false, maxZoom: 19 })
      .setView(initial ? toLatLng(initial) : patna, initial ? 16 : 13);
    instance.attributionControl.setPrefix(false);
    let loadTimeout: number | undefined;
    let fallbackAdded = false;
    const addOsmFallback = () => {
      if (fallbackAdded) return;
      fallbackAdded = true;
      window.clearTimeout(loadTimeout);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(instance);
    };
    const webgl = document.createElement('canvas').getContext('webgl2');
    if (webgl) {
      webgl.getExtension('WEBGL_lose_context')?.loseContext();
      let basemap: ReturnType<typeof maplibreGL> | undefined;
      let loaded = false;
      const switchToFallback = () => {
        if (loaded || fallbackAdded) return;
        if (basemap) {
          try { instance.removeLayer(basemap); } catch { /* ignore cleanup errors */ }
          basemap = undefined;
        }
        addOsmFallback();
      };
      try {
        basemap = maplibreGL({ style: 'https://tiles.openfreemap.org/styles/liberty' }).addTo(instance);
        const glMap = basemap.getMaplibreMap();
        glMap.once('load', () => {
          loaded = true;
          window.clearTimeout(loadTimeout);
        });
        glMap.on('error', () => {
          if (!loaded) switchToFallback();
        });
        loadTimeout = window.setTimeout(() => {
          if (!loaded) switchToFallback();
        }, 12000);
      } catch {
        switchToFallback();
      }
    } else {
      addOsmFallback();
    }
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false }));
    observer.observe(host.current);
    const setPin = ({ lat, lng }: L.LatLng) => {
      setDraft({ label: '', location: { latitude: lat, longitude: lng } });
      listener.current(null);
    };
    instance.on('click', ({ latlng }: L.LeafletMouseEvent) => setPin(latlng));

    const element = document.createElement('span');
    element.className = 'block size-6 -rotate-45 rounded-[50%_50%_50%_4px] border-2 border-white bg-[#215647] shadow-md';
    const pin = L.marker(patna, {
      draggable: true, keyboard: false,
      icon: L.divIcon({ className: '', html: element, iconSize: [24, 24], iconAnchor: [12, 25] }),
    });
    pin.on('dragend', () => setPin(pin.getLatLng()));
    map.current = instance;
    marker.current = pin;
    return () => {
      observer.disconnect();
      window.clearTimeout(loadTimeout);
      searchVersion.current += 1;
      instance.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const pin = marker.current;
    if (draft && instance && pin) pin.setLatLng(toLatLng(draft)).addTo(instance);
  }, [draft]);

  async function search() {
    if (query.trim().length < 3) return;
    const version = ++searchVersion.current;
    setSearchState('loading');
    setResults([]);
    try {
      const matches = await searchPickupLocations(query.trim(), i18n.language === 'hi' ? 'hi' : 'en', useMock);
      if (version === searchVersion.current) {
        setResults(matches);
        setSearchState('done');
      }
    } catch {
      if (version === searchVersion.current) setSearchState('failed');
    }
  }

  return <fieldset className="min-w-0 space-y-3 rounded-2xl bg-sky/65 p-3 sm:p-4">
    <legend className="px-1 font-display text-lg font-semibold">{t('Pickup location')}</legend>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-[1_1_12rem] gap-1 text-sm font-semibold">
        {t('Search an address or landmark')}
        <Input value={query} maxLength={150} onChange={(event) => {
          setQuery(event.target.value);
          searchVersion.current += 1;
          setResults([]);
          setSearchState('idle');
        }} onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); void search(); }
        }} />
      </label>
      <Button type="button" variant="outline" disabled={query.trim().length < 3 || searchState === 'loading'} onClick={() => void search()}>
        <Search aria-hidden /> {t('Search')}
      </Button>
    </div>
    {searchState === 'loading' && <p role="status" className="text-sm">{t('Searching for places…')}</p>}
    {searchState === 'failed' && <p role="status" className="text-sm">{t('Search is unavailable. You can still place a pin on the map.')}</p>}
    {searchState === 'done' && !results.length && <p role="status" className="text-sm">{t('No places found. Try a nearby landmark or place a pin.')}</p>}
    {!!results.length && <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {results.map((result, index) => <li key={`${result.label}-${index}`}>
        <button type="button" className="flex w-full items-center gap-2 rounded-lg p-2.5 text-left text-sm hover:bg-muted" onClick={() => {
          setDraft({ ...result, label: result.label.slice(0, 300) });
          onChange(null);
          setResults([]);
          setSearchState('idle');
          map.current?.setView(toLatLng(result), 16);
        }}><MapPin className="size-4 shrink-0 text-primary" aria-hidden />{result.label}</button>
      </li>)}
    </ul>}
    <p className="text-sm text-muted-foreground">{t('Tap the map or drag the pin to the pickup spot. You can also move the map and pin its centre.')}</p>
    <div ref={host} role="region" aria-label={t('Pickup map')} className="relative z-0 h-64 overflow-hidden rounded-xl border border-border bg-mint" />
    <Button type="button" variant="ghost" onClick={() => {
      const centre = map.current?.getCenter();
      if (centre) {
        setDraft({ label: '', location: { latitude: centre.lat, longitude: centre.lng } });
        onChange(null);
      }
    }}><MapPin aria-hidden /> {t('Pin map centre')}</Button>
    {draft && <label className="grid gap-1 text-sm font-semibold">{t('Address or landmark (optional)')}
      <Input maxLength={300} value={draft.label} onChange={(event) => {
        setDraft({ ...draft, label: event.target.value });
        onChange(null);
      }} />
    </label>}
    {value ? <p role="status" className="rounded-lg bg-mint p-2 text-sm font-semibold">{t('Pickup spot confirmed')}</p>
      : <Button type="button" disabled={!draft} onClick={() => { if (draft) onChange(draft); }}>
        <MapPin aria-hidden /> {t('Confirm pickup spot')}
      </Button>}
  </fieldset>;
}
