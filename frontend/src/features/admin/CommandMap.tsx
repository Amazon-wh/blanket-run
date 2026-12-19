import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { geohashBounds, type HeatmapBucket } from '../../services/analyticsService';
import type { GeoPoint } from '../../types/domain';

export type MapPin = { id: string; label: string; location: GeoPoint; kind: 'centre' | 'shelter' | 'volunteer' | 'delivery'; select: () => void };
const colors = { centre: '#0369a1', shelter: '#b45309', volunteer: '#047857', delivery: '#6d28d9' };
const coordinates = ({ latitude, longitude }: GeoPoint): L.LatLngTuple => [latitude, longitude];

export function CommandMap({ pins, lines, selected, heatmap }: {
  pins: MapPin[];
  lines: Array<{ points: L.LatLngTuple[]; estimated: boolean; selected?: boolean }>;
  selected: string | null;
  heatmap?: { mode: 'supply' | 'demand'; buckets: HeatmapBucket[] };
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { scrollWheelZoom: false }).setView([25.60, 85.14], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(instance);
    overlay.current = L.layerGroup().addTo(instance);
    map.current = instance;
    fitted.current = false;
    return () => { instance.remove(); map.current = null; overlay.current = null; };
  }, []);

  useEffect(() => {
    const layers = overlay.current;
    if (!layers || !map.current) return;
    layers.clearLayers();
    for (const line of lines) {
      if (line.points.length < 2) continue;
      L.polyline(line.points, {
        color: line.selected ? '#be185d' : colors.delivery, weight: line.selected ? 5 : 3,
        dashArray: line.estimated ? '6 6' : undefined, opacity: line.selected ? 0.95 : 0.7,
      }).addTo(layers);
    }
    for (const pin of pins) {
      const icon = L.divIcon({
        className: 'blanket-map-marker',
        html: `<span style="position:absolute;inset:14px;display:block;width:16px;height:16px;background:${colors[pin.kind]};border:2px solid white;border-radius:50%;box-shadow:0 0 0 ${selected === pin.id ? 3 : 1}px ${colors[pin.kind]}"></span>`,
        iconSize: [44, 44], iconAnchor: [22, 22],
      });
      const label = document.createElement('span');
      label.textContent = pin.label;
      const marker = L.marker(coordinates(pin.location), { icon, title: pin.label, alt: pin.label })
        .bindTooltip(label).on('click', pin.select).addTo(layers);
      marker.getElement()?.setAttribute('aria-label', pin.label);
    }
    if (!fitted.current && pins.length) {
      map.current.fitBounds(L.latLngBounds(pins.map(({ location }) => coordinates(location))), { maxZoom: 13, padding: [24, 24] });
      fitted.current = true;
    }
  }, [pins, lines, selected]);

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
        weight: 1,
        fillOpacity: 0.15 + 0.65 * Math.sqrt(bucket.quantity / maximum),
      }).bindTooltip(String(bucket.quantity)).addTo(layer);
    }
    return () => { layer.remove(); };
  }, [heatmap]);

  return <div ref={container} role="region" aria-label="Logistics map" className="z-0 h-[clamp(19rem,55vh,36rem)] rounded-2xl border border-slate-200 bg-slate-100" />;
}
