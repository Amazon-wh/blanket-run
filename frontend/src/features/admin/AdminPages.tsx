import { OperationsAlerts } from './OperationsAlerts';
import { Localized } from '../../locales/i18n';
import { BarChart3, Boxes, ClipboardList, LayoutGrid, Map, Truck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { Alert, Card } from '../../components/ui/surfaces';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import { getAnalyticsSnapshot, type AnalyticsSnapshot } from '../../services/analyticsService';
import { adminApi, type MapSnapshot } from '../../services/adminService';
import { AdminDispatchPage } from './AdminDispatchPage';

export function AdminOverviewPage() {
  const { isDemoSession } = useAuth();
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void adminApi(isDemoSession).snapshot().then((data) => {
      if (active) setSnapshot(data);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [isDemoSession, attempt]);

  useRealtimeRefresh(() => setAttempt((value) => value + 1), [
    'inventory.updated', 'request.created', 'request.updated', 'delivery.assigned',
    'delivery.status', 'emergency.created', 'volunteer.updated', 'shelter.updated', 'donation.updated',
  ]);

  const available = snapshot?.centres.flatMap((centre) => centre.inventory).reduce((total, row) => total + row.available, 0);
  const metrics = [
    { label: 'Items ready to send', action: 'View stock', count: available, icon: Boxes, color: 'bg-mint', to: '/admin/inventory' },
    { label: 'Open shelter requests', action: 'View requests', count: snapshot?.requests.length, icon: ClipboardList, color: 'bg-accent', to: '/admin/requests' },
    { label: 'Active deliveries', action: 'View deliveries', count: snapshot?.activeDeliveries.length, icon: Truck, color: 'bg-muted', to: '/admin/deliveries' },
  ];

  return (
    <div className="space-y-5">
      <PageIntro title="Operations overview" description="See what’s in stock, who needs supplies, and which deliveries are under way." icon={LayoutGrid}
        action={<Button asChild><Link to="/admin/map"><Map aria-hidden /> <Localized text="Open delivery map" /></Link></Button>} />
      {!snapshot && !failed && <p role="status">Loading the latest counts…</p>}
      {failed && <Alert role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 text-rose-900">
        <p>Could not load operations. Try refreshing the counts.</p>
        <Button variant="outline" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}><Localized text="Try again" /></Button>
      </Alert>}
      <div className="grid gap-4 sm:grid-cols-3">
        {metrics.map(({ label, count, icon: Icon, color, to, action }) => (
          <Card key={to} className="p-4 sm:p-5">
            <span className={`mb-4 grid size-11 place-items-center rounded-xl ${color}`}><Icon aria-hidden /></span>
            <h2 className="font-bold">{label}</h2>
            <p className="my-2 text-3xl font-extrabold tracking-tight text-primary tabular-nums">{count ?? '—'}</p>
            <Button asChild variant="outline"><Link to={to}>{action}</Link></Button>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function AdminMapPage() { return <AdminDispatchPage />; }
export function AdminRequestsPage() { return <AdminDispatchPage mode="requests" />; }
export function AdminInventoryPage() { return <AdminDispatchPage mode="inventory" />; }
export function AdminDeliveriesPage() { return <AdminDispatchPage mode="deliveries" />; }

export function AdminAnalyticsPage() {
  const { isDemoSession } = useAuth();
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot>();
  const [activeDeliveries, setActiveDeliveries] = useState<MapSnapshot['activeDeliveries']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(async () => {
    if (isDemoSession) {
      setSnapshot(undefined);
      setError('Sign in with an authenticated admin account to view live analytics.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [report, map] = await Promise.all([
        getAnalyticsSnapshot(),
        adminApi(false).snapshot().catch(() => undefined),
      ]);
      setSnapshot(report);
      if (map) setActiveDeliveries(map.activeDeliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [isDemoSession]);

  useEffect(() => { void refresh(); }, [refresh, attempt]);
  useRealtimeRefresh(() => { void refresh(); }, [
    'inventory.updated', 'request.created', 'request.updated', 'delivery.assigned',
    'delivery.status', 'emergency.created',
  ]);

  const metricCards = snapshot ? [
    { label: 'Total received', value: snapshot.totals.totalReceived },
    { label: 'Available', value: snapshot.totals.available },
    { label: 'Reserved', value: snapshot.totals.reserved },
    { label: 'Picked up', value: snapshot.totals.pickedUp },
    { label: 'Delivered', value: snapshot.totals.delivered },
    { label: 'Open requests', value: snapshot.requests.open },
    { label: 'Fulfilled requests', value: snapshot.requests.fulfilled },
  ] : [];

  return (
    <div className="space-y-5">
      <PageIntro title="Reports" description="Track how many supplies reach shelters and how needs change over time." icon={BarChart3} />
      {loading && <p role="status">Loading analytics…</p>}
      {error && <Alert role="alert" className="flex flex-wrap items-center justify-between gap-3">
        <p>{error}</p>
        {!isDemoSession && <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}><Localized text="Try again" /></Button>}
      </Alert>}
      {snapshot && <>
        <OperationsAlerts deliveries={activeDeliveries} outlook={snapshot.demandIntelligence} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metricCards.map(({ label, value }) => <Card key={label} className="p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums">{value.toLocaleString()}</p>
          </Card>)}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5">
            <h2 className="font-bold"><Localized text="Delivery performance" /></h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt><Localized text="Completion rate" /></dt><dd className="font-bold">{(snapshot.completionRate * 100).toFixed(1)}%</dd></div>
              <div className="flex justify-between gap-3"><dt>Median request to allocation</dt><dd className="font-bold">{snapshot.medianAllocationTimeMinutes === null ? '—' : `${snapshot.medianAllocationTimeMinutes} min`}</dd></div>
              <div className="flex justify-between gap-3"><dt>Median pickup to delivery</dt><dd className="font-bold">{snapshot.medianDeliveryTimeMinutes === null ? '—' : `${snapshot.medianDeliveryTimeMinutes} min`}</dd></div>
              <div className="flex justify-between gap-3"><dt>Requests tracked</dt><dd className="font-bold">{snapshot.requests.total}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">Completion is delivered units divided by units reserved.</p>
          </Card>
          <Card className="p-5 lg:col-span-2">
            <h2 className="font-bold"><Localized text="Unfulfilled demand" /></h2>
            <div className="mt-3 divide-y divide-border">
              {snapshot.unfulfilledDemand.map((line) => <div key={line.itemType} className="flex justify-between py-3 text-sm">
                <span>{line.itemType}</span><span className="font-bold tabular-nums">{line.quantity.toLocaleString()} units</span>
              </div>)}
            </div>
          </Card>
        </div>
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-bold"><Localized text="Supply outlook" /></h2><p className="mt-1 text-sm text-muted-foreground">Rule-based estimate from the last 30 days; incoming in-transit quantities are included.</p></div>
            <p className="text-xs text-muted-foreground">Updated {new Date(snapshot.generatedAt).toLocaleString()}</p>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead><tr className="border-b text-xs text-muted-foreground">
                <th className="py-2 pr-3"><Localized text="Item" /></th><th className="py-2 pr-3"><Localized text="Available" /></th><th className="py-2 pr-3"><Localized text="Incoming" /></th>
                <th className="py-2 pr-3"><Localized text="Daily use" /></th><th className="py-2 pr-3"><Localized text="Days remaining" /></th><th className="py-2"><Localized text="Band" /></th>
              </tr></thead>
              <tbody>{snapshot.demandIntelligence.map((row) => <tr key={row.itemType} className="border-b last:border-0">
                <th className="py-3 pr-3 font-semibold">{row.itemType}</th>
                <td className="py-3 pr-3 tabular-nums">{row.available.toLocaleString()}</td>
                <td className="py-3 pr-3 tabular-nums">{row.incomingConfirmed.toLocaleString()}</td>
                <td className="py-3 pr-3 tabular-nums">{row.averageDailyConsumption.toFixed(2)}</td>
                <td className="py-3 pr-3 tabular-nums">{row.estimatedDaysRemaining.toLocaleString()}</td>
                <td className="py-3"><span className="rounded-full bg-muted px-2 py-1 text-xs font-bold">{row.urgencyBand}</span></td>
              </tr>)}</tbody>
            </table>
          </div>
        </Card>
      </>}
    </div>
  );
}
