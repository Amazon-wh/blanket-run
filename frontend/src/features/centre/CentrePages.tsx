import { useTranslation } from 'react-i18next';
import { SectionTitle, StatStrip } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { Localized } from '../../locales/i18n';
import { Dialog } from '../../components/ui/dialog';
import { PackageCheck, Boxes, QrCode, ArrowRight } from 'lucide-react';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { DataModeBanner } from '../../components/DataModeBanner';
import { QrCodeDisplay } from '../../components/QrCodeDisplay';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { ApiClientError } from '../../services/apiClient';
import {
  adjustCentreStock,
  createBundle,
  getCentreInventory,
  getDonationById,
  listCentreBundles,
  listCentreDonations,
  listCentres,
  shouldUseMockData,
  verifyDonation,
} from '../../services/logisticsService';
import { mockStore } from '../../services/mockStore';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import type {
  Bundle,
  CentreProfile,
  Donation,
  DonationItem,
  InventoryAggregate,
  ItemType,
  StockAdjustmentReason,
} from '../../types/domain';

function useSelectedCenterId() {
  const { user } = useAuth();
  const [centerId, setCenterId] = useState(user?.centerId || '');
  return { centerId, setCenterId };
}

export function CentreOverviewPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const { centerId, setCenterId } = useSelectedCenterId();

  const [centres, setCentres] = useState<CentreProfile[]>([]);
  const [lookupId, setLookupId] = useState('');
  const [donations, setDonations] = useState<Donation[]>([]);
  const [inventory, setInventory] = useState<InventoryAggregate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal state for verifying a donation
  const [verifying, setVerifying] = useState<Donation | null>(null);
  const [verifiedItems, setVerifiedItems] = useState<DonationItem[]>([]);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const serviceCtx = {
        useMock,
        actorId: user?.userId,
        actorName: user?.name,
      };
      const [centreList, donationList, inv] = await Promise.all([
        listCentres(serviceCtx),
        listCentreDonations(serviceCtx),
        centerId ? getCentreInventory(centerId, serviceCtx) : Promise.resolve([]),
      ]);
      setCentres(centreList);
      if (!centerId && centreList[0]) setCenterId(centreList[0].centerId);
      setDonations(donationList);
      setInventory(inv);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to load centre operations data.',
      );
    } finally {
      setLoading(false);
    }
  }, [centerId, useMock, user?.name, user?.userId]);

  useRealtimeRefresh(() => { void loadData(); }, ['inventory.updated', 'donation.updated', 'delivery.status']);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openVerifyModal = (donation: Donation) => {
    setVerifying(donation);
    setVerifiedItems(donation.items.map((item) => ({ ...item })));
    setVerifyNotes('');
    setNotice(null);
    setError(null);
  };

  const handleVerifyDecision = async (decision: 'ACCEPT' | 'REJECT') => {
    if (!verifying || !centerId) return;
    setSubmitting(true);
    setError(null);

    try {
      const updated = await verifyDonation(
        verifying.donationId,
        {
          centerId,
          decision,
          verifiedItems,
          notes: verifyNotes.trim() || undefined,
        },
        ctx,
      );
      setNotice(
        decision === 'ACCEPT'
          ? `Donation ${updated.donationId} verified and added to ${centerId} available inventory.`
          : `Donation ${updated.donationId} marked REJECTED.`,
      );
      setVerifying(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Verification failed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const pendingDonations = donations.filter(
    (d) => d.status !== 'ADDED_TO_INVENTORY' && d.status !== 'REJECTED',
  );
  const completedDonations = donations.filter(
    (d) => d.status === 'ADDED_TO_INVENTORY' || d.status === 'REJECTED',
  );

  return (
    <div className="space-y-6">
      <DataModeBanner
        useMock={useMock}
        onResetMock={() => {
          mockStore.reset();
          void loadData();
        }}
      />

      <PageIntro title="Check donations" description="Review new donations and add the items you accept to stock." icon={PackageCheck} action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Collection centre"
            value={centerId}
            onChange={(e) => setCenterId(e.target.value)}
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            {centres.length > 0 ? (
              centres.map((c) => (
                <option key={c.centerId} value={c.centerId}>
                  {c.name} ({c.centerId})
                </option>
              ))
            ) : (
              <option value={centerId}>{centerId}</option>
            )}
          </select>
          <Link
            to="/centre/inventory"
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/50"
          >
            {t('View stock')}
          </Link>
          <Link
            to="/centre/bundles"
            className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary/90"
          >
            {t('QR bundles')}
          </Link>
        </div>
      } />

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      <div className="work-grid">
        <section className="paper-panel p-4 sm:p-5" aria-label={t('Donations to check')}>
          <SectionTitle title="Donations to check" description="Open a donation and count the items you accept. Accepted items are added to centre stock." />
          <div className="mt-4">
            {!useMock && (
              <form className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-muted p-3" onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          try {
            const donation = await getDonationById(lookupId.trim(), ctx);
            setDonations([donation]);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Donation lookup failed.');
          }
        }}>
          <label className="min-w-0 flex-1 text-sm font-bold">
            {t('Donation ID')}
            <input className="mt-1 block w-full rounded-xl border bg-card px-3" required value={lookupId}
              onChange={(event) => setLookupId(event.target.value)} />
          </label>
          <Button variant="outline" type="submit" className="rounded border px-3 py-1">{t('Find donation')}</Button>
              </form>
            )}
          </div>
          {loading && <p role="status" className="py-3 text-sm">{t('Loading donations…')}</p>}
          {!loading && pendingDonations.length === 0 && <p className="rounded-xl bg-mint p-4">{t('There are no donations waiting to be checked.')}</p>}
          {pendingDonations.length > 0 && <ul className="divide-y divide-border">
            {pendingDonations.map((entry) => (
              <li key={entry.donationId} className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    {entry.items.map((item) => `${item.quantity} × ${t(item.itemType)}`).join(' · ')}
                    <StatusBadge value={entry.status} />
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{entry.donorName || entry.donorId} · {t(entry.fulfilmentMethod === 'PICKUP' ? 'Volunteer pickup' : 'Drop-off')}</p>
                  <p className="text-xs text-muted-foreground">{entry.donationId}</p>
                </div>
                <Button type="button" variant="outline" onClick={() => openVerifyModal(entry)}>{t('Check donation')} <ArrowRight aria-hidden /></Button>
              </li>
            ))}
          </ul>}
        </section>
        <aside className="work-rail">
          <WorkflowSticker variant="inspection" title="Inspection queue" icon={PackageCheck}>
            <dl className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-card/60 px-3 py-2">
              <dt className="text-sm font-bold">{t('Awaiting a check')}</dt>
              <dd className="font-display text-3xl font-semibold tabular-nums">{loading ? '—' : pendingDonations.length}</dd>
            </dl>
          </WorkflowSticker>
          <section className="paper-panel p-4">
            <SectionTitle title="Ready to send" icon={Boxes} />
            <dl className="mt-3 divide-y divide-border">
              {inventory.map((row) => <div key={row.itemType} className="flex justify-between gap-2 py-2"><dt>{t(row.itemType)}</dt><dd className="font-bold tabular-nums">{row.available}</dd></div>)}
            </dl>
            <Button asChild variant="outline" className="mt-3"><Link to="/centre/inventory">{t('View stock')}</Link></Button>
          </section>
        </aside>
      </div>

      {/* Recently Verified / Rejected */}
      {completedDonations.length > 0 && (
        <section className="paper-panel p-5">
          <h2 className="text-sm font-semibold text-foreground">
            Recently Processed
          </h2>
          <ul className="mt-3 space-y-2 text-xs">
            {completedDonations.slice(0, 5).map((d) => (
              <li
                key={d.donationId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2"
              >
                <span className="font-mono font-semibold text-slate-800">
                  {d.donationId}
                </span>
                <span className="text-muted-foreground">
                  {(d.verifiedItems || d.items)
                    .map((i) => `${i.quantity}× ${i.itemType}`)
                    .join(', ')}
                </span>
                <StatusBadge value={d.status} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {verifying && (
        <Dialog open busy={submitting} onClose={() => setVerifying(null)}
          title={`Check donation ${verifying.donationId}`}
          description={`Count the items you can accept at ${centerId} before adding them to stock.`}>
          <div className="space-y-4">
            {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-3 px-2 text-sm font-bold"><span>{t('Item')}</span><span>{t('Offered')}</span><span>{t('Accepted')}</span></div>
              {verifiedItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-3 gap-3 items-center rounded-lg border border-slate-200 bg-muted/50 p-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    {t(item.itemType)} <span className="block font-normal">{t(item.condition)}</span>
                  </span>
                  <span className="font-display text-xl tabular-nums">{verifying.items[idx]?.quantity}</span>
                  <input
                    aria-label={`Accepted quantity for ${item.itemType.toLowerCase()} ${idx + 1}`}
                    type="number"
                    min={0}
                    value={item.quantity}
                    onChange={(e) =>
                      setVerifiedItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                quantity: Math.max(
                                  0,
                                  Number(e.target.value) || 0,
                                ),
                              }
                            : row,
                        ),
                      )
                    }
                    className="min-h-11 min-w-0 w-full rounded-xl border border-input bg-white px-2 py-1 text-base"
                  />
                </div>
              ))}
            </div>

            <div>
              <label htmlFor="centre-field-1" className="block text-xs font-medium text-foreground">
                <Localized text="Inspection notes" />
              </label>
              <textarea id="centre-field-1"
                rows={2}
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                placeholder="Condition check passed; dry and packed"
                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="outline"
                type="button"
                disabled={submitting}
                onClick={() => void handleVerifyDecision('REJECT')}
                className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Localized text="Reject donation" />
              </Button>
              <Button variant="outline"
                type="button"
                disabled={submitting}
                onClick={() => void handleVerifyDecision('ACCEPT')}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {t(submitting ? 'Saving…' : 'Accept and add to stock')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function CentreInventoryPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const { centerId, setCenterId } = useSelectedCenterId();

  const [inventory, setInventory] = useState<InventoryAggregate[]>([]);
  const [centres, setCentres] = useState<CentreProfile[]>([]);
  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [delta, setDelta] = useState<number>(-1);
  const [reason, setReason] =
    useState<StockAdjustmentReason>('AUDIT_ADJUSTMENT');
  const [referenceId, setReferenceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const serviceCtx = {
        useMock,
        actorId: user?.userId,
        actorName: user?.name,
      };
      const [centreList, inv] = await Promise.all([
        listCentres(serviceCtx),
        centerId ? getCentreInventory(centerId, serviceCtx) : Promise.resolve([]),
      ]);
      setCentres(centreList);
      if (!centerId && centreList[0]) setCenterId(centreList[0].centerId);
      setInventory(inv);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to load inventory.',
      );
    } finally {
      setLoading(false);
    }
  }, [centerId, useMock, user?.name, user?.userId]);

  useRealtimeRefresh(() => { void loadInventory(); }, ['inventory.updated', 'delivery.status']);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!centerId) {
      setError('Select a collection centre first.');
      return;
    }
    if (delta === 0) {
      setError('Adjustment delta cannot be 0.');
      return;
    }

    try {
      const updated = await adjustCentreStock(
        centerId,
        {
          itemType,
          delta,
          reason,
          referenceId: referenceId.trim() || undefined,
        },
        ctx,
      );
      setNotice(
        `Adjusted ${updated.itemType} stock by ${delta > 0 ? `+${delta}` : delta}. Available: ${updated.available}.`,
      );
      setReferenceId('');
      await loadInventory();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Stock adjustment failed.',
      );
    }
  };

  return (
    <div className="space-y-6">
      <DataModeBanner useMock={useMock} />

      <PageIntro title="Centre stock" description="See which supplies are ready, set aside, out for delivery, or delivered." icon={Boxes} action={
        <div className="flex items-center gap-2">
          <select
            aria-label="Collection centre"
            value={centerId}
            onChange={(e) => setCenterId(e.target.value)}
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium"
          >
            {centres.map((c) => (
              <option key={c.centerId} value={c.centerId}>
                {c.name} ({c.centerId})
              </option>
            ))}
          </select>
          <Link
            to="/centre"
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium text-foreground"
          >
            ← Queue
          </Link>
        </div>
      } />

      <div className="work-grid">
      <section className="space-y-3">
        <SectionTitle title="Stock by item" description="Ready to send is stock you can use now. Set aside is stock reserved for a delivery." />
        {loading && <p role="status">{t('Loading stock…')}</p>}
        {!loading && inventory.length === 0 && <p className="paper-panel p-4">{t('No stock has been recorded for this centre.')}</p>}
        {inventory.map((row) => {
          const counted = row.available + row.reserved + row.pickedUp + row.delivered;
          return (
            <article key={row.itemType} className="paper-panel space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xl font-semibold">{t(row.itemType)}</h3>
                <span className="text-sm text-muted-foreground">{t('Total received')} · {row.totalReceived}</span>
              </div>
              <StatStrip values={[
                { label: 'Ready to send', value: row.available },
                { label: 'Set aside', value: row.reserved, tone: 'accent' },
                { label: 'On the way', value: row.pickedUp, tone: 'sky' },
                { label: 'Delivered', value: row.delivered, tone: 'clay' },
              ]} />
              {counted !== row.totalReceived && <p className="rounded-xl bg-clay p-3 text-sm">{t('Stock totals do not match')} · {counted}</p>}
            </article>
          );
        })}
      </section>
      <form
        onSubmit={handleAdjust}
        className="paper-panel work-rail space-y-4 p-5"
      >
        <h2 className="text-lg font-bold text-foreground">
          <Localized text="Correct a stock count" />
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="centre-field-2" className="block text-xs font-medium text-foreground">
              Item Type
            </label>
            <select id="centre-field-2"
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            >
              <option value="BLANKET"><Localized text="BLANKET" /></option>
              <option value="JACKET"><Localized text="JACKET" /></option>
            </select>
          </div>
          <div>
            <label htmlFor="centre-field-3" className="block text-xs font-medium text-foreground">
              <Localized text="Quantity to add or remove" />
            </label>
            <input id="centre-field-3"
              type="number"
              value={delta}
              onChange={(e) => setDelta(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="centre-field-4" className="block text-xs font-medium text-foreground">
              Reason
            </label>
            <select id="centre-field-4"
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as StockAdjustmentReason)
              }
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            >
              <option value="AUDIT_ADJUSTMENT">Audit Adjustment</option>
              <option value="DAMAGED">Damaged Goods</option>
              <option value="VERIFIED_DONATION">Verified Donation</option>
            </select>
          </div>
          <div>
            <label htmlFor="centre-field-5" className="block text-xs font-medium text-foreground">
              Reference ID (Optional)
            </label>
            <input id="centre-field-5"
              type="text"
              value={referenceId}
              onChange={(e) => setReferenceId(e.target.value)}
              placeholder="e.g., D101"
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>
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

        <Button
          type="submit"
          className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90"
        >
          <Localized text="Save stock correction" />
        </Button>
      </form>
      </div>
    </div>
  );
}

export function CentreBundlesPage() {
  const { t } = useTranslation();
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const { centerId, setCenterId } = useSelectedCenterId();

  const [inventory, setInventory] = useState<InventoryAggregate[]>([]);
  const [freshBundle, setFreshBundle] = useState<Bundle>();
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [centres, setCentres] = useState<CentreProfile[]>([]);
  const [itemType, setItemType] = useState<ItemType>('BLANKET');
  const [quantity, setQuantity] = useState(15);
  const [donationId, setDonationId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ctx = {
    useMock,
    actorId: user?.userId,
    actorName: user?.name,
  };

  const loadBundles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const serviceCtx = {
        useMock,
        actorId: user?.userId,
        actorName: user?.name,
      };
      const [centreList, bundleList, stock] = await Promise.all([
        listCentres(serviceCtx),
        centerId ? listCentreBundles(centerId, serviceCtx) : Promise.resolve([]),
        centerId ? getCentreInventory(centerId, serviceCtx) : Promise.resolve([]),
      ]);
      setCentres(centreList);
      if (!centerId && centreList[0]) setCenterId(centreList[0].centerId);
      setBundles(bundleList);
      setInventory(stock);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to load bundles.',
      );
    } finally {
      setLoading(false);
    }
  }, [centerId, useMock, user?.name, user?.userId]);

  useRealtimeRefresh(() => { void loadBundles(); }, ['inventory.updated', 'delivery.status']);

  useEffect(() => {
    void loadBundles();
  }, [loadBundles]);

  const handleCreateBundle = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!centerId) {
      setError('Select a collection centre first.');
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
      setError('Bundle quantity must be a whole number between 1 and 10000.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createBundle(
        {
          centerId,
          itemType,
          quantity,
          donationId: donationId.trim() || undefined,
        },
        ctx,
      );
      setFreshBundle(created);
      setNotice('Bundle ready to scan');
      setDonationId('');
      await loadBundles();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `[${err.code}] ${err.message}`
          : 'Unable to create bundle.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <DataModeBanner useMock={useMock} />

      <PageIntro title="QR bundles" description="Pack supplies together and create a code to scan at pickup." icon={QrCode} action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Collection centre"
            value={centerId}
            onChange={(e) => { setCenterId(e.target.value); setFreshBundle(undefined); }}
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium"
          >
            {centres.map((c) => (
              <option key={c.centerId} value={c.centerId}>
                {c.name} ({c.centerId})
              </option>
            ))}
          </select>
          <Link
            to="/centre"
            className="rounded-lg border border-input bg-white px-3 py-2 text-xs font-medium text-foreground"
          >
            ← Queue
          </Link>
        </div>
      } />

      <div className="work-grid">
      <form
        onSubmit={handleCreateBundle}
        className="paper-panel p-5 space-y-4"
      >
        <h2 className="text-lg font-bold text-foreground">
          <Localized text="Pack a bundle" />
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 items-end">
          <div>
            <label htmlFor="centre-field-6" className="block text-xs font-medium text-foreground">
              Item Type
            </label>
            <select id="centre-field-6"
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            >
              <option value="BLANKET"><Localized text="BLANKET" /></option>
              <option value="JACKET"><Localized text="JACKET" /></option>
            </select>
          </div>
          <div>
            <label htmlFor="centre-field-7" className="block text-xs font-medium text-foreground">
              Bundle Quantity
            </label>
            <input id="centre-field-7"
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="centre-field-8" className="block text-xs font-medium text-foreground">
              Source Donation (Optional)
            </label>
            <input id="centre-field-8"
              type="text"
              value={donationId}
              onChange={(e) => setDonationId(e.target.value)}
              placeholder="e.g., D100"
              className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={submitting || !centerId}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {t(submitting ? 'Creating bundle…' : 'Create bundle and QR code')}
          </Button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {t(notice)}
          </div>
        )}
      </form>
      <aside className="work-rail">
        <WorkflowSticker variant="scan" title={freshBundle ? 'Bundle ready to scan' : 'Bundle QR label'} icon={QrCode}>
          {freshBundle && (
            <>
              <QrCodeDisplay tokenId={freshBundle.qrTokenId} size={136} />
              <p className="text-sm font-bold">{freshBundle.quantity} × {t(freshBundle.itemType)} · {freshBundle.bundleId}</p>
            </>
          )}
          <p className="border-t border-dashed border-primary/35 pt-3 text-sm">
            {t('Place the QR label on the outside of the bundle for the volunteer to scan at pickup.')}
          </p>
        </WorkflowSticker>
        <section className="sticker-surface bg-mint p-4">
          <SectionTitle title="Ready to send" icon={Boxes} />
          {inventory.map((row) => <p key={row.itemType} className="mt-2 flex justify-between gap-3 text-sm font-bold"><span>{t(row.itemType)}</span><span>{row.available}</span></p>)}
        </section>
      </aside>
      </div>
      <SectionTitle title="Packed bundles" description="Show the bundle QR code to the volunteer at pickup." />
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading bundles...</p>
      ) : bundles.length === 0 ? (
        <div className="paper-panel p-6 text-sm text-muted-foreground">
          No bundles packed at {centerId} yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.filter((bundle) => bundle.bundleId !== freshBundle?.bundleId).map((bundle) => (
            <div
              key={bundle.bundleId}
              className="paper-panel p-4 flex flex-wrap items-start justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    {bundle.bundleId}
                  </span>
                  <StatusBadge value={bundle.status} />
                </div>
                <p className="text-sm font-medium text-slate-800">
                  {bundle.quantity}× {bundle.itemType}
                </p>
                {bundle.donationId && (
                  <p className="text-xs text-muted-foreground">
                    Donation: {bundle.donationId}
                  </p>
                )}
                <p className="text-xs text-slate-400">
                  {new Date(bundle.createdAt).toLocaleString()}
                </p>
              </div>
              <QrCodeDisplay tokenId={bundle.qrTokenId} size={96} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
