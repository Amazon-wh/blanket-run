import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Link } from 'react-router-dom';
import { ApiClientError, apiClient } from '../../services/apiClient';
import type { ItemType, UrgencyLevel } from '../../types/domain';

interface MapCentreMarker {
  centerId: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  geohash: string;
  status: 'ACTIVE' | 'INACTIVE';
  inventory: Array<{
    itemType: ItemType;
    available: number;
    reserved: number;
    pickedUp: number;
    delivered: number;
    totalReceived: number;
  }>;
}

interface MapRequestMarker {
  requestId: string;
  shelterId: string;
  urgency: UrgencyLevel;
  status: string;
  items: Array<{
    itemType: ItemType;
    requestedQuantity: number;
    allocatedQuantity: number;
    fulfilledQuantity: number;
    outstandingQuantity: number;
  }>;
  createdAt: string;
}

interface AdminMapDataResponse {
  success: true;
  data: {
    centres: MapCentreMarker[];
    openRequests: MapRequestMarker[];
    generatedAt: string;
  };
}

const DEFAULT_CENTER: [number, number] = [25.5941, 85.1376];

export function AdminMapPage() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [centres, setCentres] = useState<MapCentreMarker[]>([]);
  const [openRequests, setOpenRequests] = useState<MapRequestMarker[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [showCentres, setShowCentres] = useState<boolean>(true);
  const [itemFilter, setItemFilter] = useState<'ALL' | ItemType>('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | UrgencyLevel>('ALL');
  const [selectedCentre, setSelectedCentre] = useState<MapCentreMarker | null>(null);

  const fetchMapData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await apiClient.get<AdminMapDataResponse>('/admin/map-data');
      setCentres(response.data.centres);
      setOpenRequests(response.data.openRequests);
      setGeneratedAt(response.data.generatedAt);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(`Backend returned HTTP ${err.status} (${err.code}): ${err.message}`);
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load map data from backend.',
        );
      }
      setCentres([]);
      setOpenRequests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMapData();
  }, [fetchMapData]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return;
    }
    const map = L.map(mapContainerRef.current).setView(DEFAULT_CENTER, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();
    if (!showCentres) return;

    const visibleCentres = centres.filter((centre) => {
      if (itemFilter === 'ALL') return true;
      return centre.inventory.some((stock) => stock.itemType === itemFilter && stock.available > 0);
    });

    const bounds: Array<[number, number]> = [];
    for (const centre of visibleCentres) {
      if (!Number.isFinite(centre.latitude) || !Number.isFinite(centre.longitude)) {
        continue;
      }
      const totalAvailable = centre.inventory.reduce((sum, item) => sum + item.available, 0);
      const marker = L.circleMarker([centre.latitude, centre.longitude], {
        radius: 10,
        color: '#0f172a',
        weight: 2,
        fillColor: totalAvailable > 0 ? '#10b981' : '#f59e0b',
        fillOpacity: 0.9,
      });
      marker.bindTooltip(`${centre.name} (${totalAvailable} available)`);
      marker.on('click', () => setSelectedCentre(centre));
      marker.addTo(group);
      bounds.push([centre.latitude, centre.longitude]);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }
  }, [centres, itemFilter, showCentres]);

  const filteredRequests = openRequests.filter((req) => {
    if (urgencyFilter !== 'ALL' && req.urgency !== urgencyFilter) return false;
    if (itemFilter !== 'ALL' && !req.items.some((item) => item.itemType === itemFilter)) {
      return false;
    }
    return true;
  });

  const totals = centres.reduce(
    (acc, centre) => {
      for (const stock of centre.inventory) {
        acc.available += stock.available;
        acc.reserved += stock.reserved;
        acc.pickedUp += stock.pickedUp;
        acc.delivered += stock.delivered;
      }
      return acc;
    },
    { available: 0, reserved: 0, pickedUp: 0, delivered: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Admin Logistics Command Map</h1>
          <p className="text-sm text-slate-600">
            Live data loaded from <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GET /api/v1/admin/map-data</code>
            {generatedAt ? ` · Updated ${new Date(generatedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchMapData()}
            disabled={loading}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? 'Refreshing...' : 'Refresh Map Data'}
          </button>
          <Link
            to="/admin/requests"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Requests →
          </Link>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Map data unavailable from backend:</strong> {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-xs font-medium text-slate-500">Available</div>
          <div className="text-xl font-bold text-emerald-700">{totals.available}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-xs font-medium text-slate-500">Reserved</div>
          <div className="text-xl font-bold text-amber-700">{totals.reserved}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-xs font-medium text-slate-500">Picked Up</div>
          <div className="text-xl font-bold text-blue-700">{totals.pickedUp}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-xs font-medium text-slate-500">Open Requests</div>
          <div className="text-xl font-bold text-rose-700">{filteredRequests.length}</div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-4">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Layers &amp; Filters</h2>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={showCentres}
              onChange={(e) => setShowCentres(e.target.checked)}
              className="rounded border-slate-300"
            />
            Collection Centres ({centres.length})
          </label>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Item Type</label>
            <select
              value={itemFilter}
              onChange={(e) => setItemFilter(e.target.value as 'ALL' | ItemType)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="ALL">All Items</option>
              <option value="BLANKET">Blankets</option>
              <option value="JACKET">Jackets</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Request Urgency</label>
            <select
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as 'ALL' | UrgencyLevel)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              <option value="ALL">All Urgencies</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Open Requests ({filteredRequests.length})
            </h3>
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {filteredRequests.length === 0 ? (
                <p className="text-xs text-slate-500">No open requests loaded.</p>
              ) : (
                filteredRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{req.urgency}</span>
                      <span className="text-slate-500">{req.status}</span>
                    </div>
                    <div className="mt-1 text-slate-600">
                      {req.items
                        .map((i) => `${i.itemType}: ${i.outstandingQuantity} needed`)
                        .join(', ')}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-2">
          <div ref={mapContainerRef} className="h-[460px] w-full" />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Selected Centre Details</h2>
          {!selectedCentre ? (
            <p className="mt-2 text-xs text-slate-500">
              Click a centre marker on the map to inspect its stock breakdown.
            </p>
          ) : (
            <div className="mt-3 space-y-2 text-sm">
              <div className="font-semibold text-slate-900">{selectedCentre.name}</div>
              <div className="text-xs text-slate-600">{selectedCentre.location}</div>
              <div className="text-xs text-slate-500">
                ID: {selectedCentre.centerId} · Status: {selectedCentre.status}
              </div>
              <div className="space-y-1.5 border-t border-slate-200 pt-2">
                {selectedCentre.inventory.length === 0 ? (
                  <p className="text-xs text-slate-500">No stock records yet.</p>
                ) : (
                  selectedCentre.inventory.map((stock) => (
                    <div
                      key={stock.itemType}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
                    >
                      <div className="font-semibold text-slate-800">{stock.itemType}</div>
                      <div className="mt-1 grid grid-cols-2 gap-1 text-slate-600">
                        <span>Available: {stock.available}</span>
                        <span>Reserved: {stock.reserved}</span>
                        <span>Picked Up: {stock.pickedUp}</span>
                        <span>Delivered: {stock.delivered}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
