import { Localized } from '../../locales/i18n';
import { Dialog } from '../../components/ui/dialog';
import { PackageCheck, Boxes, QrCode } from 'lucide-react';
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
            View stock
          </Link>
          <Link
            to="/centre/bundles"
            className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary/90"
          >
            View QR bundles
          </Link>
        </div>
      } />

      {!useMock && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          try {
            const donation = await getDonationById(lookupId.trim(), ctx);
            setDonations([donation]);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Donation lookup failed.');
          }
        }}>
          <label>
            Donation ID
            <input className="ml-2 rounded border px-2 py-1" required value={lookupId}
              onChange={(event) => setLookupId(event.target.value)} />
          </label>
          <Button variant="outline" type="submit" className="rounded border px-3 py-1">Find donation</Button>
        </form>
      )}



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

      {/* Pending Donations Table */}
      <section tabIndex={0} aria-label="Donations to check" className="rounded-2xl border border-border bg-card shadow-sm overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-foreground">
            Donations to check ({pendingDonations.length})
          </h2>
        </div>

        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">Loading queue...</p>
        ) : pendingDonations.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            There are no donations waiting to be checked.
          </p>
        ) : (
          <table className="w-full min-w-[34rem] divide-y divide-slate-200 text-sm">
            <thead className="bg-muted/50 text-left text-xs font-semibold text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Donation</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3"><Localized text="Status" /></th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pendingDonations.map((d) => (
                <tr key={d.donationId}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-semibold text-foreground">
                      {d.donationId}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {d.donorName || d.donorId}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {d.items
                      .map((i) => `${i.quantity}× ${i.itemType}`)
                      .join(', ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {d.fulfilmentMethod}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={d.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="outline"
                      type="button"
                      onClick={() => openVerifyModal(d)}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      Inspect &amp; Verify
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Live Inventory Snapshot */}
      <div className="grid gap-4 sm:grid-cols-2">
        {inventory.map((stock) => (
          <div
            key={stock.itemType}
            className="rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">
                {stock.itemType} Stock ({centerId})
              </span>
              <span className="text-xs font-mono text-muted-foreground">
                Total Received: {stock.totalReceived}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-4 text-center">
              <div className="rounded-lg bg-emerald-50 p-2">
                <p className="text-lg font-bold text-emerald-800">
                  {stock.available}
                </p>
                <p className="text-xs text-emerald-700"><Localized text="Available" /></p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2">
                <p className="text-lg font-bold text-amber-800">
                  {stock.reserved}
                </p>
                <p className="text-xs text-amber-700"><Localized text="Reserved" /></p>
              </div>
              <div className="rounded-lg bg-indigo-50 p-2">
                <p className="text-lg font-bold text-indigo-800">
                  {stock.pickedUp}
                </p>
                <p className="text-xs text-indigo-700">Picked Up</p>
              </div>
              <div className="rounded-lg bg-sky-50 p-2">
                <p className="text-lg font-bold text-sky-800">
                  {stock.delivered}
                </p>
                <p className="text-xs text-sky-700"><Localized text="Delivered" /></p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Recently Verified / Rejected */}
      {completedDonations.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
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
              {verifiedItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-3 gap-3 items-center rounded-lg border border-slate-200 bg-muted/50 p-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    {item.itemType}
                  </span>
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
                  <span className="text-muted-foreground">{item.condition}</span>
                </div>
              ))}
            </div>

            <div>
              <label htmlFor="centre-field-1" className="block text-xs font-medium text-foreground">
                Inspection Notes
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
                Reject Goods
              </Button>
              <Button variant="outline"
                type="button"
                disabled={submitting}
                onClick={() => void handleVerifyDecision('ACCEPT')}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {submitting ? 'Committing...' : 'Accept & Add to Inventory'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function CentreInventoryPage() {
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

      <div tabIndex={0} role="region" aria-label="Centre stock table" className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">Loading stock ledger...</p>
        ) : (
          <table className="w-full min-w-[34rem] divide-y divide-slate-200 text-sm">
            <thead className="bg-muted/50 text-left text-xs font-semibold text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Item Type</th>
                <th className="px-4 py-3"><Localized text="Available" /></th>
                <th className="px-4 py-3"><Localized text="Reserved" /></th>
                <th className="px-4 py-3">Picked Up</th>
                <th className="px-4 py-3"><Localized text="Delivered" /></th>
                <th className="px-4 py-3">Total Received</th>
                <th className="px-4 py-3">Invariant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {inventory.map((row) => {
                const sum =
                  row.available + row.reserved + row.pickedUp + row.delivered;
                const balanced = sum === row.totalReceived;
                return (
                  <tr key={row.itemType}>
                    <td className="px-4 py-3 font-semibold text-foreground">
                      {row.itemType}
                    </td>
                    <td className="px-4 py-3 text-emerald-700 font-semibold">
                      {row.available}
                    </td>
                    <td className="px-4 py-3 text-amber-700">{row.reserved}</td>
                    <td className="px-4 py-3 text-indigo-700">
                      {row.pickedUp}
                    </td>
                    <td className="px-4 py-3 text-sky-700">{row.delivered}</td>
                    <td className="px-4 py-3 font-semibold text-foreground">
                      {row.totalReceived}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                          balanced
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {balanced ? 'Balanced' : `Mismatch (${sum})`}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <form
        onSubmit={handleAdjust}
        className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4"
      >
        <h2 className="text-lg font-bold text-foreground">
          Documented Stock Adjustment
        </h2>

        <div className="grid gap-4 sm:grid-cols-4">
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
              Quantity Delta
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
          Record Stock Movement
        </Button>
      </form>
    </div>
  );
}

export function CentreBundlesPage() {
  const { user, isDemoSession } = useAuth();
  const useMock = shouldUseMockData(isDemoSession);
  const { centerId, setCenterId } = useSelectedCenterId();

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
      const [centreList, bundleList] = await Promise.all([
        listCentres(serviceCtx),
        centerId ? listCentreBundles(centerId, serviceCtx) : Promise.resolve([]),
      ]);
      setCentres(centreList);
      if (!centerId && centreList[0]) setCenterId(centreList[0].centerId);
      setBundles(bundleList);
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
      setNotice(
        `Bundle ${created.bundleId} created with QR token ${created.qrTokenId}.`,
      );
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

      <form
        onSubmit={handleCreateBundle}
        className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4"
      >
        <h2 className="text-lg font-bold text-foreground">
          Pack New QR Bundle
        </h2>
        <div className="grid gap-4 sm:grid-cols-4 items-end">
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
            {submitting ? 'Generating...' : 'Generate Bundle & QR'}
          </Button>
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
      </form>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading bundles...</p>
      ) : bundles.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No bundles packed at {centerId} yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.map((bundle) => (
            <div
              key={bundle.bundleId}
              className="rounded-2xl border border-border bg-card p-4 shadow-sm flex items-start justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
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
