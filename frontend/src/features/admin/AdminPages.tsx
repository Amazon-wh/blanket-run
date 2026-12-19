import { BarChart3, Boxes, ClipboardList, LayoutGrid, Map, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageIntro } from '../../components/PageIntro';
import { Button } from '../../components/ui/button';
import { Alert, Card } from '../../components/ui/surfaces';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeRefresh } from '../../services/realtimeClient';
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
        action={<Button asChild><Link to="/admin/map"><Map aria-hidden /> Open delivery map</Link></Button>} />
      {!snapshot && !failed && <p role="status">Loading the latest counts…</p>}
      {failed && <Alert role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 text-rose-900">
        <p>Could not load operations. Try refreshing the counts.</p>
        <Button variant="outline" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Try again</Button>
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
  return (
    <div className="space-y-5">
      <PageIntro title="Reports" description="Track how many supplies reach shelters and how needs change over time." icon={BarChart3} />
      <Card className="p-6">
        <h2 className="text-lg font-bold">Reports are not available yet</h2>
        <p className="my-3 text-muted-foreground">The operations overview shows current stock, requests, and deliveries.</p>
        <Button asChild variant="outline"><Link to="/admin">Open operations overview</Link></Button>
      </Card>
    </div>
  );
}
