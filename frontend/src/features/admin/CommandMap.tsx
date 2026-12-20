import { mapLayers } from './mapLayers';
import { createElement, useEffect, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './commandMap.css';
import { geohashBounds, type HeatmapBucket } from '../../services/analyticsService';
import type { GeoPoint } from '../../types/domain';

setWorkerUrl(workerUrl);

export type MapPin = { id: string; label: string; location: GeoPoint; kind: keyof typeof mapLayers; select: () => void };
const markerGlyphs = Object.fromEntries(Object.entries(mapLayers).map(([kind, { icon }]) => [
  kind, renderToStaticMarkup(createElement(icon, { size: 16, 'aria-hidden': true })),
]));

const coordinates = ({ latitude, longitude }: GeoPoint): L.LatLngTuple => [latitude, longitude];

export function CommandMap({ pins, lines, selected, heatmap, onUnavailable, compact = false, fitPreview = false }: {
  pins: MapPin[];
  lines: Array<{ points: L.LatLngTuple[]; estimated: boolean; selected?: boolean }>;
  selected: Pick<MapPin, 'kind' | 'id'> | null;
  onUnavailable?: () => void;
  compact?: boolean;
  fitPreview?: boolean;
  heatmap?: { mode: 'supply' | 'demand'; buckets: HeatmapBucket[] };
}) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const fittedPreview = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { scrollWheelZoom: false, maxZoom: 19 }).setView([25.60, 85.14], 12);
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
    observer.observe(container.current);
    const shading = instance.createPane('stock-shading');
    shading.style.zIndex = '390';
    overlay.current = L.layerGroup().addTo(instance);
    map.current = instance;
    fitted.current = false;
    return () => {
      observer.disconnect();
      window.clearTimeout(loadTimeout);
      instance.remove();
      map.current = null;
      overlay.current = null;
    };
  }, [onUnavailable]);

  useEffect(() => {
    const layers = overlay.current;
    if (!layers || !map.current) return;
    layers.clearLayers();
    for (const line of lines) {
      if (line.points.length < 2) continue;
      L.polyline(line.points, {
        color: line.selected ? '#215647' : '#a55328', weight: line.selected ? 5 : 3,
        dashArray: line.estimated ? '6 6' : undefined, opacity: line.selected ? 0.95 : 0.7,
      }).addTo(layers);
    }
    for (const pin of pins) {
      const isSelected = selected?.kind === pin.kind && selected.id === pin.id;
      const icon = L.divIcon({
        className: isSelected ? 'blanket-map-marker is-selected' : 'blanket-map-marker',
        html: `<span class="marker-sticker" style="--pin-color:${mapLayers[pin.kind].tone}">${markerGlyphs[pin.kind]}</span>`,
        iconSize: [44, 44], iconAnchor: [22, 44], tooltipAnchor: [0, -39],
      });
      const label = document.createElement('span');
      label.textContent = pin.label;
      const marker = L.marker(coordinates(pin.location), { icon, title: pin.label, alt: pin.label, zIndexOffset: isSelected ? 1000 : 0 })
        .bindTooltip(label).on('click', pin.select).addTo(layers);
      const element = marker.getElement();
      element?.setAttribute('aria-label', pin.label);
      element?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        pin.select();
      });
    }
    const preview = fitPreview ? lines.find(({ selected }) => selected)?.points : undefined;
    const previewKey = preview?.join(';');
    if (preview && previewKey !== fittedPreview.current) {
      map.current.fitBounds(L.latLngBounds(preview), { maxZoom: 15, padding: [30, 30], animate: false });
      fitted.current = true;
    }
    fittedPreview.current = previewKey;
    if (!fitted.current && pins.length) {
      map.current.fitBounds(L.latLngBounds(pins.map(({ location }) => coordinates(location))), { maxZoom: 13, padding: [24, 24] });
      fitted.current = true;
    }
  }, [pins, lines, selected, fitPreview]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !heatmap) return;
    const layer = L.layerGroup().addTo(instance);
    const maximum = heatmap.buckets.reduce((max, bucket) => Math.max(max, bucket.quantity), 1);
    for (const bucket of heatmap.buckets) {
      const bounds = geohashBounds(bucket.geohash);
      if (!bounds || bucket.quantity <= 0) continue;
      L.rectangle(bounds, {
        color: heatmap.mode === 'supply' ? '#047857' : '#b45309',
        pane: 'stock-shading',
        weight: 1,
        fillOpacity: 0.15 + 0.65 * Math.sqrt(bucket.quantity / maximum),
      }).bindTooltip(String(bucket.quantity)).addTo(layer);
    }
    return () => { layer.remove(); };
  }, [heatmap]);

  return <div ref={container} role="region" aria-label={t('Delivery map')} className={`command-map z-0 rounded-2xl border-2 border-border bg-mint ${compact ? 'h-52' : 'h-[clamp(19rem,55vh,36rem)]'}`} />;
}
