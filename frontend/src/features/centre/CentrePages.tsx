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

      {!useMock && (
        <form className="flex items-end gap-3" onSubmit={async (event) => {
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
          <button type="submit" className="rounded border px-3 py-1">Find donation</button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Collection Centre — Verification Queue
          </h1>
          <p className="text-sm text-slate-600">
            Inspect incoming donations and atomically commit accepted items into
            centre inventory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={centerId}
            onChange={(e) => setCenterId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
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
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Inventory Ledger →
          </Link>
          <Link
            to="/centre/bundles"
            className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            QR Bundles →
          </Link>
        </div>
      </div>

      {/* Live Inventory Snapshot */}
      <div className="grid gap-4 sm:grid-cols-2">
        {inventory.map((stock) => (
          <div
            key={stock.itemType}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                {stock.itemType} Stock ({centerId})
              </span>
              <span className="text-xs font-mono text-slate-500">
                Total Received: {stock.totalReceived}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-emerald-50 p-2">
                <p className="text-lg font-bold text-emerald-800">
                  {stock.available}
                </p>
                <p className="text-[11px] text-emerald-700">Available</p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2">
                <p className="text-lg font-bold text-amber-800">
                  {stock.reserved}
                </p>
                <p className="text-[11px] text-amber-700">Reserved</p>
              </div>
              <div className="rounded-lg bg-indigo-50 p-2">
                <p className="text-lg font-bold text-indigo-800">
                  {stock.pickedUp}
                </p>
                <p className="text-[11px] text-indigo-700">Picked Up</p>
              </div>
              <div className="rounded-lg bg-sky-50 p-2">
                <p className="text-lg font-bold text-sky-800">
                  {stock.delivered}
                </p>
                <p className="text-[11px] text-sky-700">Delivered</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Pending Donations Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Pending Verification ({pendingDonations.length})
          </h2>
        </div>

        {loading ? (
          <p className="p-6 text-sm text-slate-500">Loading queue...</p>
        ) : pendingDonations.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            All donations have been processed. Submit a new donation in the
            Donor Portal to verify more stock.
          </p>
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Donation</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pendingDonations.map((d) => (
                <tr key={d.donationId}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-semibold text-slate-900">
                      {d.donationId}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {d.donorName || d.donorId}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {d.items
                      .map((i) => `${i.quantity}× ${i.itemType}`)
                      .join(', ')}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {d.fulfilmentMethod}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge value={d.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openVerifyModal(d)}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      Inspect &amp; Verify
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Recently Verified / Rejected */}
      {completedDonations.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">
            Recently Processed
          </h2>
          <ul className="mt-3 space-y-2 text-xs">
            {completedDonations.slice(0, 5).map((d) => (
              <li
                key={d.donationId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
              >
                <span className="font-mono font-semibold text-slate-800">
                  {d.donationId}
                </span>
                <span className="text-slate-600">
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

      {/* Verification Modal */}
      {verifying && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Verify Donation {verifying.donationId}
              </h3>
              <button
                type="button"
                onClick={() => setVerifying(null)}
                className="text-sm text-slate-500 hover:text-slate-800"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Confirm actual physical quantities accepted at{' '}
              <span className="font-semibold">{centerId}</span> before
              committing to inventory.
            </p>

            <div className="space-y-2.5">
              {verifiedItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-3 gap-3 items-center rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-800">
                    {item.itemType}
                  </span>
                  <input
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
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                  <span className="text-slate-600">{item.condition}</span>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Inspection Notes
              </label>
              <textarea
                rows={2}
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                placeholder="Condition check passed; dry and packed"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleVerifyDecision('REJECT')}
                className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                Reject Goods
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleVerifyDecision('ACCEPT')}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {submitting ? 'Committing...' : 'Accept & Add to Inventory'}
              </button>
            </div>
          </div>
        </div>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Centre Inventory Ledger
          </h1>
          <p className="text-sm text-slate-600">
            Enforces <code>totalReceived = available + reserved + pickedUp + delivered</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={centerId}
            onChange={(e) => setCenterId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
          >
            {centres.map((c) => (
              <option key={c.centerId} value={c.centerId}>
                {c.name} ({c.centerId})
              </option>
            ))}
          </select>
          <Link
            to="/centre"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            ← Queue
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-sm text-slate-500">Loading stock ledger...</p>
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Item Type</th>
                <th className="px-4 py-3">Available</th>
                <th className="px-4 py-3">Reserved</th>
                <th className="px-4 py-3">Picked Up</th>
                <th className="px-4 py-3">Delivered</th>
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
                    <td className="px-4 py-3 font-semibold text-slate-900">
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
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {row.totalReceived}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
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
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Documented Stock Adjustment
        </h2>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Item Type
            </label>
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BLANKET">BLANKET</option>
              <option value="JACKET">JACKET</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Quantity Delta
            </label>
            <input
              type="number"
              value={delta}
              onChange={(e) => setDelta(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Reason
            </label>
            <select
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as StockAdjustmentReason)
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="AUDIT_ADJUSTMENT">Audit Adjustment</option>
              <option value="DAMAGED">Damaged Goods</option>
              <option value="VERIFIED_DONATION">Verified Donation</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Reference ID (Optional)
            </label>
            <input
              type="text"
              value={referenceId}
              onChange={(e) => setReferenceId(e.target.value)}
              placeholder="e.g., D101"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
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

        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          Record Stock Movement
        </button>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            QR-Coded Relief Bundles
          </h1>
          <p className="text-sm text-slate-600">
            Generate traceable bundles encoding only an opaque{' '}
            <code>qrTokenId</code> (no PII).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={centerId}
            onChange={(e) => setCenterId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
          >
            {centres.map((c) => (
              <option key={c.centerId} value={c.centerId}>
                {c.name} ({c.centerId})
              </option>
            ))}
          </select>
          <Link
            to="/centre"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            ← Queue
          </Link>
        </div>
      </div>

      <form
        onSubmit={handleCreateBundle}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Pack New QR Bundle
        </h2>
        <div className="grid gap-4 sm:grid-cols-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Item Type
            </label>
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value as ItemType)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="BLANKET">BLANKET</option>
              <option value="JACKET">JACKET</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Bundle Quantity
            </label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Source Donation (Optional)
            </label>
            <input
              type="text"
              value={donationId}
              onChange={(e) => setDonationId(e.target.value)}
              placeholder="e.g., D100"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || !centerId}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Generating...' : 'Generate Bundle & QR'}
          </button>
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
      </form>

      {loading ? (
        <p className="text-sm text-slate-500">Loading bundles...</p>
      ) : bundles.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          No bundles packed at {centerId} yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.map((bundle) => (
            <div
              key={bundle.bundleId}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex items-start justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {bundle.bundleId}
                  </span>
                  <StatusBadge value={bundle.status} />
                </div>
                <p className="text-sm font-medium text-slate-800">
                  {bundle.quantity}× {bundle.itemType}
                </p>
                {bundle.donationId && (
                  <p className="text-xs text-slate-500">
                    Donation: {bundle.donationId}
                  </p>
                )}
                <p className="text-[11px] text-slate-400">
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
