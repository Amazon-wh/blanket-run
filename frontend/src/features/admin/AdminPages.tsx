import { PhaseStubCard } from '../../components/PhaseStubCard';
import { AdminDispatchPage } from './AdminDispatchPage';

export function AdminOverviewPage() { return <AdminDispatchPage />; }
export function AdminMapPage() { return <AdminDispatchPage />; }
export function AdminRequestsPage() { return <AdminDispatchPage mode="requests" />; }
export function AdminInventoryPage() { return <AdminDispatchPage mode="inventory" />; }
export function AdminDeliveriesPage() { return <AdminDispatchPage mode="deliveries" />; }

export function AdminAnalyticsPage() {
  return (
    <PhaseStubCard
      title="Impact and operations analytics"
      phaseBadge="Phase 4"
      description="View fulfillment rates and demand trends when analytics are available."
      endpoints={[{ method: 'GET', path: '/admin/analytics' }]}
      nextTasks={[]}
      quickLinks={[{ label: 'Command map', to: '/admin/map' }]}
    />
  );
}
