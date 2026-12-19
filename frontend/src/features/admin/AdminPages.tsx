import { useTranslation } from 'react-i18next';
import { SectionTitle, StatStrip } from '../../components/Workflow';
import { WorkflowSticker } from '../../components/WorkflowSticker';
import { StatusBadge } from '../../components/StatusBadge';
import { OperationsAlerts } from './OperationsAlerts';
import { Localized } from '../../locales/i18n';
import { BarChart3, ClipboardList, LayoutGrid, Map, ClipboardCheck } from 'lucide-react';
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
  const { t } = useTranslation();
  const { isDemoSession } = useAuth();
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void adminApi(isDemoSession).snapshot().then((data) => {
      if (active) { setSnapshot(data); setFailed(false); }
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
  const urgent = snapshot?.requests.filter((request) => request.urgency === 'CRITICAL' || request.emergencyReason) ?? [];
  const interventions = snapshot?.activeDeliveries.filter((delivery) => delivery.reallocationRequired || delivery.hasPendingReceipt) ?? [];
  return (
    <div className="space-y-5">
      <PageIntro title="Operations overview" description="See what’s in stock, who needs supplies, and which deliveries are under way." icon={LayoutGrid}
        action={<Button asChild><Link to="/admin/map"><Map aria-hidden /> <Localized text="Open delivery map" /></Link></Button>} />
      {!snapshot && !failed && <p role="status">Loading the latest counts…</p>}
      {failed && <Alert role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 text-rose-900">
        <p>Could not load operations. Try refreshing the counts.</p>
        <Button variant="outline" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}><Localized text="Try again" /></Button>
      </Alert>}
      <div className="work-grid">
        <section className="paper-panel space-y-4 p-4 sm:p-5">
          <SectionTitle title="Needs attention" description="Open an urgent request or a delivery flagged for review to see what action is needed." icon={ClipboardList} />
          {!isDemoSession && snapshot && <OperationsAlerts deliveries={snapshot.activeDeliveries} />}
          {snapshot && !urgent.length && !interventions.length && <p className="rounded-xl bg-mint p-3">{t('No urgent requests or deliveries to review.')}</p>}
          {urgent.length > 0 && <div>
            <h3 className="text-lg font-semibold">{t('Urgent shelter requests')}</h3>
            <ul className="mt-2 divide-y divide-border">{urgent.slice(0, 5).map((request) => (
              <li key={request.requestId}><Link className="action-row" to={`/admin/requests?request=${encodeURIComponent(request.requestId)}`}>
                <span className="font-bold">{snapshot?.shelters.find((shelter) => shelter.shelterId === request.shelterId)?.name ?? request.shelterId}</span>
                <StatusBadge value={request.urgency} />
              </Link></li>
            ))}</ul>
          </div>}
          {interventions.length > 0 && <div>
            <h3 className="text-lg font-semibold">{t('Deliveries to review')}</h3>
            <ul className="mt-2 divide-y divide-border">{interventions.slice(0, 5).map((delivery) => (
              <li key={delivery.deliveryId}><Link className="action-row" to={`/admin/deliveries?delivery=${encodeURIComponent(delivery.deliveryId)}`}>
                <span className="font-bold">{delivery.deliveryId}</span>
                <StatusBadge value={delivery.reallocationRequired ? 'REALLOCATION_REQUIRED' : 'AWAITING_SHELTER_CONFIRMATION'} />
              </Link></li>
            ))}</ul>
          </div>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild><Link to="/admin/requests">{t('View requests')}</Link></Button>
            <Button variant="outline" asChild><Link to="/admin/deliveries">{t('View deliveries')}</Link></Button>
          </div>
        </section>
        <aside className="work-rail">
          <WorkflowSticker variant="clipboard" title="Operations at a glance" icon={ClipboardCheck}>
            <dl className="divide-y divide-primary-foreground/25 rounded-xl border border-primary-foreground/25 bg-card/10 px-3">
              {([
                ['Items ready to send', available],
                ['Open shelter requests', snapshot?.requests.length],
                ['Active deliveries', snapshot?.activeDeliveries.length],
              ] as const).map(([label, count]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-2">
                  <dt className="text-sm">{t(label)}</dt>
                  <dd className="font-display text-2xl font-semibold text-accent tabular-nums">{count ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </WorkflowSticker>
        </aside>
      </div>
    </div>
  );
}

export function AdminMapPage() { return <AdminDispatchPage />; }
export function AdminRequestsPage() { return <AdminDispatchPage mode="requests" />; }
export function AdminInventoryPage() { return <AdminDispatchPage mode="inventory" />; }
export function AdminDeliveriesPage() { return <AdminDispatchPage mode="deliveries" />; }

export function AdminAnalyticsPage() {
  const { t } = useTranslation();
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

  const maxUnfilled = Math.max(1, ...(snapshot?.unfulfilledDemand.map((line) => line.quantity) ?? []));
  return (
    <div className="space-y-5">
      <PageIntro title="Reports" description="Track how many supplies reach shelters and how needs change over time." icon={BarChart3} />
      {loading && <p role="status">Loading analytics…</p>}
      {isDemoSession ? <section className="paper-panel max-w-lg space-y-3 p-5">
        <SectionTitle title="Sign in to see live reports" icon={BarChart3} />
        <p className="text-muted-foreground">{t('Reports use current stock, requests, and deliveries from an administrator account.')}</p>
        <Button asChild><Link to="/login" state={{ returnTo: '/admin/analytics' }}>{t('Sign in')}</Link></Button>
      </section> : error && <Alert role="alert" className="flex flex-wrap items-center justify-between gap-3">
        <p>{error}</p>
        <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}><Localized text="Try again" /></Button>
      </Alert>}
      {snapshot && <>
        <OperationsAlerts deliveries={activeDeliveries} outlook={snapshot.demandIntelligence} />
        <StatStrip values={[
          { label: 'Total received', value: snapshot.totals.totalReceived.toLocaleString(), tone: 'sky' },
          { label: 'Ready to send', value: snapshot.totals.available.toLocaleString() },
          { label: 'Set aside', value: snapshot.totals.reserved.toLocaleString(), tone: 'accent' },
          { label: 'On the way', value: snapshot.totals.pickedUp.toLocaleString(), tone: 'sky' },
          { label: 'Delivered', value: snapshot.totals.delivered.toLocaleString(), tone: 'clay' },
          { label: 'Open shelter requests', value: snapshot.requests.open.toLocaleString(), tone: 'accent' },
          { label: 'Fulfilled requests', value: snapshot.requests.fulfilled.toLocaleString() },
        ]} />
        <div className="grid gap-4 min-[1200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <Card className="space-y-3 bg-sky/50 p-5">
            <SectionTitle title="Delivery performance" />
            <p className="font-display text-4xl font-semibold tabular-nums">{(snapshot.completionRate * 100).toFixed(1)}%</p>
            <p className="text-sm text-muted-foreground">{t('Share of reserved items that reached shelters.')}</p>
            <dl className="space-y-3 border-t border-border pt-3 text-sm">
              <div className="flex justify-between gap-3"><dt>{t('Typical wait to set supplies aside')}</dt><dd className="font-bold">{snapshot.medianAllocationTimeMinutes === null ? '—' : `${snapshot.medianAllocationTimeMinutes} min`}</dd></div>
              <div className="flex justify-between gap-3"><dt>{t('Typical time from pickup to drop-off')}</dt><dd className="font-bold">{snapshot.medianDeliveryTimeMinutes === null ? '—' : `${snapshot.medianDeliveryTimeMinutes} min`}</dd></div>
              <div className="flex justify-between gap-3"><dt>{t('Requests tracked')}</dt><dd className="font-bold">{snapshot.requests.total}</dd></div>
            </dl>
          </Card>
          <Card className="space-y-4 bg-clay/50 p-5">
            <SectionTitle title="Supplies still needed" description="These quantities are still outstanding across shelter requests." />
            {snapshot.unfulfilledDemand.map((line) => <div key={line.itemType}>
              <p className="flex justify-between gap-3 font-bold"><span>{t(line.itemType)}</span><span className="tabular-nums">{line.quantity.toLocaleString()}</span></p>
              <div aria-hidden className="mt-1.5 h-3 overflow-hidden rounded-full bg-muted">
                <div className={`h-full rounded-full ${line.itemType === 'BLANKET' ? 'bg-primary' : 'bg-[#ba604c]'}`} style={{ width: `${line.quantity * 100 / maxUnfilled}%` }} />
              </div>
            </div>)}
          </Card>
        </div>
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><SectionTitle title="Supply outlook" /><p className="mt-1 text-sm text-muted-foreground">{t('Estimates use the last 30 days and include supplies already on the way.')}</p></div>
            <p className="text-xs text-muted-foreground">Updated {new Date(snapshot.generatedAt).toLocaleString()}</p>
          </div>
          <div tabIndex={0} role="region" aria-label={t('Supply outlook')} className="mt-4 overflow-x-auto">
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
