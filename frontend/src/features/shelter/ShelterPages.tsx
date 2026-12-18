import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { ApiClientError } from '../../services/apiClient';
import {
  cancelShelterRequest,
  createShelterRequest,
  getRequestById,
  listShelterRequests,
  registerShelter,
  shouldUseMockData,
  updateShelterRequest,
} from '../../services/logisticsService';
import { ShelterReceipts } from './ShelterReceipts';
import { mockStore } from '../../services/mockStore';
import type { ItemType, ShelterRequest, UrgencyLevel } from '../../types/domain';

function rememberedShelter(userId?: string) {
  return userId ? sessionStorage.getItem(`blanket_run_shelter:${userId}`) ?? '' : '';
}

export function ShelterOverviewPage() {
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const [shelterId, setShelterId] = useState(user?.shelterId || rememberedShelter(user?.userId));
  const [selectedShelter, setSelectedShelter] = useState(shelterId);
  const [showRegistration, setShowRegistration] = useState(false);
  const [receiptRefresh, setReceiptRefresh] = useState(0);

  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [quantity, setQuantity] = useState(50);
  const [urgency, setUrgency] = useState<UrgencyLevel>('CRITICAL');
  const [notes, setNotes] = useState('');

  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listShelterRequests(selectedShelter, {
        useMock,
        actorId: user?.userId,
        actorName: user?.name,
      });
      setRequests(list);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to load shelter requests.',
      );
    } finally {
      setLoading(false);
    }
  }, [selectedShelter, useMock, user?.name, user?.userId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!shelterId.trim()) {
      setError('Enter your registered shelter ID.');
      return;
    }

    if (quantity <= 0) {
      setError('Requested quantity must be positive.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createShelterRequest(
        shelterId.trim(),
        {
          itemType,
          quantity,
          urgency,
          notes: notes.trim() || undefined,
        },
        ctx,
      );
      setNotice(
        `Request ${created.requestId} created (${created.urgency} · ${created.quantity} ${created.itemType}).`,
      );
      setNotes('');
      selectShelter(shelterId.trim());
      if (selectedShelter === shelterId.trim()) await loadRequests();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Failed to submit request.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  function selectShelter(id: string) {
    setShelterId(id);
    setSelectedShelter(id);
    if (!useMock && user?.userId) sessionStorage.setItem(`blanket_run_shelter:${user.userId}`, id);
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      const id = await registerShelter({
        name: String(fields.get('name')), location: String(fields.get('location')),
        latitude: Number(fields.get('latitude')), longitude: Number(fields.get('longitude')),
      });
      selectShelter(id);
      setShowRegistration(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register shelter.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <DataModeBanner
        useMock={useMock}
        onResetMock={() => {
          mockStore.reset();
          void loadRequests();
          setReceiptRefresh((value) => value + 1);
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Shelter Portal — Submit Supply Request
          </h1>
          <p className="text-sm text-slate-600">
            Request winter supplies for{' '}
            <span className="font-semibold">{shelterId}</span> and track
            allocated vs outstanding stock.
          </p>
        </div>
        <Link
          to={`/shelter/requests${selectedShelter ? `?shelterId=${encodeURIComponent(selectedShelter)}` : ''}`}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Manage All Requests →
        </Link>
      </div>

      {!useMock && (
        <div className="space-y-3">
          <button type="button" className="text-sm underline" onClick={() => setShowRegistration((show) => !show)}>
            {showRegistration ? 'Close shelter registration' : 'Register a shelter'}
          </button>
          {showRegistration && (
            <form onSubmit={handleRegister} className="grid max-w-xl gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
              <label className="text-sm">Shelter name<input className="block w-full rounded border p-2" name="name" required minLength={2} maxLength={150} /></label>
              <label className="text-sm">Location<input className="block w-full rounded border p-2" name="location" required minLength={2} maxLength={300} /></label>
              <label className="text-sm">Latitude<input className="block w-full rounded border p-2" name="latitude" type="number" step="any" min={-90} max={90} required /></label>
              <label className="text-sm">Longitude<input className="block w-full rounded border p-2" name="longitude" type="number" step="any" min={-180} max={180} required /></label>
              <button className="rounded bg-slate-900 px-3 py-2 text-sm text-white" disabled={submitting}>Save shelter</button>
            </form>
          )}
        </div>
      )}
      {useMock && (
        <label className="inline-flex items-center gap-2 text-sm">
          Demo shelter
          <select value={selectedShelter} onChange={(event) => selectShelter(event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
            <option value="S101">Gandhi Maidan Shelter</option>
            <option value="S102">Rajendra Nagar Shelter</option>
          </select>
        </label>
      )}
      <ShelterReceipts key={receiptRefresh} demo={useMock} actorId={user?.userId ?? ''}
        shelterId={selectedShelter} onConfirmed={loadRequests} />

      <div className="grid gap-6 lg:grid-cols-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">
            New Supply Request
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Item Type
            </label>
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BLANKET">Blanket</option>
              <option value="JACKET">Jacket</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Quantity Needed
              </label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) =>
                  setQuantity(Math.max(1, Number(e.target.value) || 1))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Urgency
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Operational Notes
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Night occupancy increased; urgent winter intake"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          {!useMock && !user?.shelterId && (
            <label className="block text-sm">
              Registered shelter ID
              <input className="ml-2 rounded border px-2 py-1" required value={shelterId}
                onChange={(event) => setShelterId(event.target.value)} />
            </label>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Submit Supply Request'}
          </button>
        </form>

        <section className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Shelter requests
          </h2>
          {loading ? (
            <p className="mt-4 text-sm text-slate-500">Loading requests...</p>
          ) : requests.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No shelter requests yet.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {requests.map((req) => {
                const outstanding = Math.max(
                  0,
                  req.quantity - req.allocatedQuantity - req.deliveredQuantity,
                );
                return (
                  <li
                    key={req.requestId}
                    className="rounded-lg border border-slate-200 p-4 hover:border-slate-300"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/shelter/requests/${req.requestId}`}
                        className="font-mono text-sm font-semibold text-slate-900 hover:underline"
                      >
                        {req.requestId} · {req.items?.map((item) => `${item.requestedQuantity}× ${item.itemType}`).join(', ') ?? `${req.quantity}× ${req.itemType}`}
                      </Link>
                      <div className="flex items-center gap-2">
                        <StatusBadge value={req.urgency} />
                        <StatusBadge value={req.status} />
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
                      <span>Allocated: {req.allocatedQuantity}</span>
                      <span>Delivered: {req.deliveredQuantity}</span>
                      {req.allocatedQuantity > 0 && (req.status === 'CANCELLED' || req.allocatedQuantity + req.deliveredQuantity > req.quantity) &&
                        <span className="font-medium text-amber-800">Dispatch reallocation pending</span>}
                      <span className="font-semibold text-slate-900">
                        Outstanding: {outstanding}
                      </span>
                    </div>
                    {req.notes && (
                      <p className="mt-1.5 text-xs text-slate-500">
                        {req.notes}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function ShelterRequestsPage() {
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const [search] = useSearchParams();
  const shelterId = search.get('shelterId') ?? (user?.shelterId || rememberedShelter(user?.userId));

  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [urgencyFilter, setUrgencyFilter] = useState<string>('ALL');
  const [itemFilter, setItemFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    listShelterRequests(shelterId, {
      useMock,
      actorId: user?.userId,
      actorName: user?.name,
    })
      .then(setRequests)
      .catch((err) => {
        setError(
          err instanceof ApiClientError
            ? `[${err.code}] ${err.message}`
            : 'Unable to load requests.',
        );
      })
      .finally(() => setLoading(false));
  }, [shelterId, useMock, user?.name, user?.userId]);

  const filtered = requests.filter((r) => {
    if (urgencyFilter !== 'ALL' && r.urgency !== urgencyFilter) return false;
    if (itemFilter !== 'ALL' && r.itemType !== itemFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={useMock} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Shelter Supply Requests
          </h1>
          <p className="text-sm text-slate-600">
            Filter active requests and adjust requirements as occupancy changes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Urgencies</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Items</option>
            <option value="BLANKET">Blankets</option>
            <option value="JACKET">Jackets</option>
          </select>
          <Link
            to="/shelter"
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white"
          >
            + New Request
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-slate-500">Loading requests...</p>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            No matching requests found.
          </p>
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Request ID</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Requested</th>
                <th className="px-4 py-3">Allocated</th>
                <th className="px-4 py-3">Delivered</th>
                <th className="px-4 py-3">Urgency</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((req) => (
                <tr key={req.requestId} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">
                    <Link
                      to={`/shelter/requests/${req.requestId}`}
                      className="text-amber-700 hover:underline"
                    >
                      {req.requestId}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{req.items?.map((item) => item.itemType).join(', ') ?? req.itemType}</td>
                  <td className="px-4 py-3 font-semibold">{req.quantity}</td>
                  <td className="px-4 py-3 text-sky-700">
                    {req.allocatedQuantity}
                  </td>
                  <td className="px-4 py-3 text-emerald-700">
                    {req.deliveredQuantity}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={req.urgency} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={req.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function ShelterRequestDetailPage() {
  const { id } = useParams();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);

  const [request, setRequest] = useState<ShelterRequest | null>(null);
  const [quantity, setQuantity] = useState(0);
  const [urgency, setUrgency] = useState<UrgencyLevel>('HIGH');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getRequestById(id, {
      useMock,
      actorId: user?.userId,
      actorName: user?.name,
    })
      .then((found) => {
        setRequest(found);
        setQuantity(found.quantity);
        setUrgency(found.urgency);
        setNotes(found.notes || '');
      })
      .catch((err) => {
        setError(
          err instanceof ApiClientError
            ? `[${err.code}] ${err.message}`
            : 'Unable to load request.',
        );
      })
      .finally(() => setLoading(false));
  }, [id, useMock, user?.name, user?.userId]);

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateShelterRequest(
        id,
        { quantity, urgency, notes: notes.trim() || undefined },
        ctx,
      );
      setRequest(updated);
      setNotice('Request updated. Unpicked allocations will adjust accordingly.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Update failed.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!id) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const cancelled = await cancelShelterRequest(id, ctx);
      setRequest(cancelled);
      setNotice('Request cancelled.');
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Cancel failed.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={useMock} />

      <Link
        to="/shelter/requests"
        className="text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        ← Back to Supply Requests
      </Link>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading request {id}...
        </div>
      ) : !request ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error || 'Request not found.'}
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-semibold font-mono text-slate-900">
                {request.requestId}
              </h1>
              <div className="flex items-center gap-2">
                <StatusBadge value={request.urgency} />
                <StatusBadge value={request.status} />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Shelter</dt>
                <dd className="font-medium text-slate-900">
                  {request.shelterName || request.shelterId}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Item Type</dt>
                <dd className="font-medium text-slate-900">
                  {request.items?.map((item) => `${item.requestedQuantity}× ${item.itemType}`).join(', ') ?? request.itemType}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Allocated</dt>
                <dd className="font-medium text-sky-700">
                  {request.allocatedQuantity}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Delivered</dt>
                <dd className="font-medium text-emerald-700">
                  {request.deliveredQuantity}
                </dd>
              </div>
            </dl>

            {(request.items?.length ?? 1) > 1 && (
              <p className="text-xs text-slate-500">Quantity editing is available for single-item requests.</p>
            )}
          </section>

          <form
            onSubmit={handleUpdate}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Adjust Requirement
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Updated Quantity
                </label>
                <input
                  type="number"
                  disabled={(request.items?.length ?? 1) > 1}
                  min={request.deliveredQuantity}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Urgency
                </label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {notice}
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={saving || request.status === 'CANCELLED'}
                onClick={() => void handleCancel()}
                className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                Cancel Request
              </button>
              <button
                type="submit"
                disabled={saving || request.status === 'CANCELLED'}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
