import { useTranslation } from 'react-i18next';
import { SectionTitle, StatStrip } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { Dialog } from '../../components/ui/dialog';
import { Localized } from '../../locales/i18n';
import { ArrowUpRight, House, ClipboardList, PackageCheck } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import { useRealtimeRefresh } from '../../services/realtimeClient';
import type { ItemType, ShelterRequest, UrgencyLevel } from '../../types/domain';

function rememberedShelter(userId?: string) {
  return userId ? sessionStorage.getItem(`blanket_run_shelter:${userId}`) ?? '' : '';
}

export function ShelterOverviewPage() {
  const { t } = useTranslation();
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
  useRealtimeRefresh(() => { void loadRequests(); }, ['request.created', 'request.updated', 'delivery.status', 'emergency.created']);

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

      <PageIntro title="Shelter supplies" description="Ask for blankets or jackets and confirm deliveries when they arrive." icon={House} action={
        <Button asChild variant="outline"><Link
          to={`/shelter/requests${selectedShelter ? `?shelterId=${encodeURIComponent(selectedShelter)}` : ''}`}
        >
          {t('View requests')}
        </Link></Button>
      } />

      {!useMock && (
        <div className="space-y-3">
          <Button variant="outline" type="button" className="text-sm underline" onClick={() => setShowRegistration((show) => !show)}>
            {showRegistration ? 'Close shelter registration' : 'Register a shelter'}
          </Button>
          {showRegistration && (
            <form onSubmit={handleRegister} className="grid max-w-xl gap-3 paper-panel p-5 sm:grid-cols-2">
              <label className="text-sm">Shelter name<input className="block w-full rounded border p-2" name="name" required minLength={2} maxLength={150} /></label>
              <label className="text-sm">Location<input className="block w-full rounded border p-2" name="location" required minLength={2} maxLength={300} /></label>
              <label className="text-sm"><Localized text="Latitude" /><input className="block w-full rounded border p-2" name="latitude" type="number" step="any" min={-90} max={90} required /></label>
              <label className="text-sm"><Localized text="Longitude" /><input className="block w-full rounded border p-2" name="longitude" type="number" step="any" min={-180} max={180} required /></label>
              <Button className="rounded bg-primary px-3 py-2 text-sm text-white" disabled={submitting}>Save shelter</Button>
            </form>
          )}
        </div>
      )}
      {useMock && (
        <label className="inline-flex items-center gap-2 text-sm">
          Demo shelter
          <select value={selectedShelter} onChange={(event) => selectShelter(event.target.value)}
            className="rounded-lg border border-input bg-white px-2 py-1.5">
            <option value="S101">Gandhi Maidan Shelter</option>
            <option value="S102">Rajendra Nagar Shelter</option>
          </select>
        </label>
      )}
      <div className="work-grid">
      <div className="space-y-4">
      <div id="confirm-delivery" tabIndex={-1} className="scroll-mt-4">
      <ShelterReceipts key={`${selectedShelter}:${receiptRefresh}`} demo={useMock} actorId={user?.userId ?? ''}
        shelterId={selectedShelter} onConfirmed={loadRequests} />
      </div>

        <section className="paper-panel p-4 sm:p-5">
          <SectionTitle title="Shelter requests" description="Open a request to see what has arrived and what is still needed." />
          {loading && <p role="status" className="mt-3 text-sm">{t('Loading requests…')}</p>}
          {!loading && requests.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{t('No shelter requests yet.')}</p>}
          <div className="mt-3 grid gap-3">{requests.map((request) => <SupplyRequestCard key={request.requestId} request={request} />)}</div>
        </section>
      </div>
      <aside className="work-rail">
        <WorkflowSticker variant="stamp" title="Supplies arrived?" icon={PackageCheck}>
          <Button asChild variant="outline"><a href="#confirm-delivery">{t('Go to delivery confirmation')} <ArrowUpRight aria-hidden /></a></Button>
        </WorkflowSticker>
        <form
          id="new-request"
          onSubmit={handleSubmit}
          className="paper-panel scroll-mt-4 space-y-4 p-4 sm:p-5"
        >
          <SectionTitle title="Request supplies" />

          <div>
            <label htmlFor="shelter-field-1" className="block text-xs font-medium text-foreground">
              Item Type
            </label>
            <select id="shelter-field-1"
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            >
              <option value="BLANKET"><Localized text="Blanket" /></option>
              <option value="JACKET"><Localized text="Jacket" /></option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="shelter-field-2" className="block text-xs font-medium text-foreground">
                {t('Quantity needed')}
              </label>
              <input id="shelter-field-2"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) =>
                  setQuantity(Math.max(1, Number(e.target.value) || 1))
                }
                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="shelter-field-3" className="block text-xs font-medium text-foreground">
                <Localized text="Urgency" />
              </label>
              <select id="shelter-field-3"
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
              >
                <option value="CRITICAL"><Localized text="Critical" /></option>
                <option value="HIGH"><Localized text="High" /></option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="shelter-field-4" className="block text-xs font-medium text-foreground">
              {t('Notes (optional)')}
            </label>
            <textarea id="shelter-field-4"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Night occupancy increased; urgent winter intake"
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          {!useMock && !user?.shelterId && (
            <label className="block text-sm">
              {t('Registered shelter ID')}
              <input className="ml-2 rounded border px-2 py-1" required value={shelterId}
                onChange={(event) => setShelterId(event.target.value)} />
            </label>
          )}
          <Button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {t(submitting ? 'Sending request…' : 'Send request')}
          </Button>
        </form>
      </aside>
      </div>
    </div>
  );
}

function SupplyRequestCard({ request }: { request: ShelterRequest }) {
  const { t } = useTranslation();
  const contents = request.items?.map((item) => `${item.requestedQuantity} × ${t(item.itemType)}`).join(' · ') ?? `${request.quantity} × ${t(request.itemType)}`;
  return (
    <Link to={`/shelter/requests/${request.requestId}`} className="paper-panel block p-4 transition-colors hover:bg-muted">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{contents}</h3>
        <div className="flex flex-wrap gap-1"><StatusBadge value={request.urgency} /><StatusBadge value={request.status} /></div>
      </div>
      <p className="my-2 text-xs text-muted-foreground">{request.requestId}</p>
      <StatStrip values={[...requestCounts(request)]} />
      {request.emergencyReason && <p className="mt-2 text-sm">{request.emergencyReason}</p>}
    </Link>
  );
}

function requestCounts(request: ShelterRequest) {
  return [
    { label: 'Requested', value: request.quantity, tone: 'sky' },
    { label: 'Set aside', value: request.allocatedQuantity, tone: 'accent' },
    { label: 'Received', value: request.deliveredQuantity, tone: 'mint' },
    { label: 'Still needed', value: request.status === 'CANCELLED' ? 0 : Math.max(0, request.quantity - request.allocatedQuantity - request.deliveredQuantity), tone: 'clay' },
  ] as const;
}

export function ShelterRequestsPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const [search] = useSearchParams();
  const shelterId = search.get('shelterId') ?? (user?.shelterId || rememberedShelter(user?.userId));

  const [requests, setRequests] = useState<ShelterRequest[]>([]);
  const [urgencyFilter, setUrgencyFilter] = useState<string>('ALL');
  const [itemFilter, setItemFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeVersion, setRealtimeVersion] = useState(0);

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
  }, [shelterId, useMock, user?.name, user?.userId, realtimeVersion]);

  useRealtimeRefresh(() => setRealtimeVersion((version) => version + 1), [
    'request.created', 'request.updated', 'delivery.status', 'emergency.created',
  ]);

  const filtered = requests.filter((r) => {
    if (urgencyFilter !== 'ALL' && r.urgency !== urgencyFilter) return false;
    if (itemFilter !== 'ALL' && r.itemType !== itemFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <DataModeBanner useMock={useMock} />

      <PageIntro title="Supply requests" description="See what your shelter has requested, what arrived, and what you still need." icon={ClipboardList} action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by urgency" value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value)}
            className="rounded-lg border border-input bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Urgencies</option>
            <option value="CRITICAL"><Localized text="Critical" /></option>
            <option value="HIGH"><Localized text="High" /></option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            aria-label="Filter by item" value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
            className="rounded-lg border border-input bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Items</option>
            <option value="BLANKET"><Localized text="Blankets" /></option>
            <option value="JACKET"><Localized text="Jackets" /></option>
          </select>
          <Link
            to="/shelter"
            className="rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-white"
          >
            + New Request
          </Link>
        </div>
      } />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading && <p role="status">{t('Loading requests…')}</p>}
      {!loading && filtered.length === 0 && <p className="paper-panel p-4">{t('No matching requests found.')}</p>}
      <div className="grid gap-3 min-[1200px]:grid-cols-2">{filtered.map((request) => <SupplyRequestCard key={request.requestId} request={request} />)}</div>
    </div>
  );
}

export function ShelterRequestDetailPage() {
  const { id } = useParams();
  return <ShelterRequestEditor key={id} id={id} />;
}

function ShelterRequestEditor({ id }: { id?: string }) {
  const { t } = useTranslation();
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
  const [realtimeVersion, setRealtimeVersion] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const editing = useRef(false);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    getRequestById(id, {
      useMock,
      actorId: user?.userId,
      actorName: user?.name,
    })
      .then((found) => {
        if (!active) return;
        setError(null);
        setRequest(found);
        if (!editing.current) {
          setQuantity(found.quantity);
          setUrgency(found.urgency);
          setNotes(found.notes || '');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `[${err.code}] ${err.message}`
            : 'Unable to load request.',
        );
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, useMock, user?.name, user?.userId, realtimeVersion]);

  useRealtimeRefresh(() => setRealtimeVersion((version) => version + 1), [
    'request.updated', 'delivery.status', 'emergency.created',
  ]);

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
      editing.current = false;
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
      editing.current = false;
      setRequest(cancelled);
      setConfirmCancel(false);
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
        className="text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        ← Back to Supply Requests
      </Link>

      <PageIntro title="Request details" description="Check what has arrived and update what you still need." icon={ClipboardList} />
      {loading ? <p role="status">{t('Loading requests…')}</p> : !request ? <p role="alert" className="paper-panel p-4">{error || t('Request not found.')}</p> : (
        <div className="work-grid">
          <section className="paper-panel space-y-4 p-5">
            <SectionTitle title="Request progress" description="Still needed is the quantity that has yet to reach your shelter." action={<StatusBadge value={request.status} />} />
            <p className="text-sm text-muted-foreground">{request.shelterName || request.shelterId} · {request.requestId}</p>
            <StatStrip values={[...requestCounts(request)]} />
            {request.items && request.items.length > 1 && <ul className="divide-y divide-border">
              {request.items.map((item) => <li key={item.itemType} className="py-3">
                <h3 className="mb-2 font-semibold">{t(item.itemType)}</h3>
                <StatStrip values={[
                  { label: 'Requested', value: item.requestedQuantity, tone: 'sky' },
                  { label: 'Set aside', value: item.allocatedQuantity, tone: 'accent' },
                  { label: 'Received', value: item.fulfilledQuantity },
                  { label: 'Still needed', value: request.status === 'CANCELLED' ? 0 : Math.max(0, item.requestedQuantity - item.allocatedQuantity - item.fulfilledQuantity), tone: 'clay' },
                ]} />
              </li>)}
            </ul>}
            {request.notes && <p>{request.notes}</p>}
            {(request.items?.length ?? 1) > 1 && <p className="text-sm text-muted-foreground">{t('Quantity editing is available for single-item requests.')}</p>}
          </section>
          <form
            onSubmit={handleUpdate}
            onChange={() => { editing.current = true; }}
            className="paper-panel work-rail space-y-4 p-5"
          >
            <h2 className="text-lg font-bold text-foreground">
              {t('Edit request')}
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="shelter-field-5" className="block text-xs font-medium text-foreground">
                  {t('Updated quantity')}
                </label>
                <input id="shelter-field-5"
                  type="number"
                  disabled={(request.items?.length ?? 1) > 1}
                  min={request.deliveredQuantity}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="shelter-field-6" className="block text-xs font-medium text-foreground">
                  <Localized text="Urgency" />
                </label>
                <select id="shelter-field-6"
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                  className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
                >
                  <option value="CRITICAL"><Localized text="CRITICAL" /></option>
                  <option value="HIGH"><Localized text="HIGH" /></option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="shelter-field-7" className="block text-xs font-medium text-foreground">
                <Localized text="Notes" />
              </label>
              <textarea id="shelter-field-7"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {error}
              </div>
            )}
            {notice && (
              <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {notice}
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button variant="outline"
                type="button"
                disabled={saving || request.status === 'CANCELLED'}
                onClick={() => setConfirmCancel(true)}
                className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {t('Cancel request')}
              </Button>
              <Button
                type="submit"
                disabled={saving || request.status === 'CANCELLED'}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
              >
                {t(saving ? 'Saving…' : 'Save changes')}
              </Button>
            </div>
          </form>
          <Dialog open={confirmCancel} busy={saving} onClose={() => setConfirmCancel(false)} title={t('Cancel this request?')} description={t('The team will stop sending new supplies for this request.')}>
            {error && <p role="alert" className="mb-3 rounded-xl bg-clay p-2">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmCancel(false)}>{t('Keep request')}</Button>
              <Button type="button" variant="destructive" disabled={saving} onClick={() => void handleCancel()}>{t('Cancel request')}</Button>
            </div>
          </Dialog>
        </div>
      )}
    </div>
  );
}
