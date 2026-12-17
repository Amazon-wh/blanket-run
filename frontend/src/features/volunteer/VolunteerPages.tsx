import { useParams } from 'react-router-dom';
import { PhaseStubCard } from '../../components/PhaseStubCard';

export function VolunteerOverviewPage() {
  return (
    <PhaseStubCard
      title="Volunteer Portal — Dispatch Feed"
      phaseBadge="Phase 0 Shell · Phase 2 Target"
      description="Toggle availability, inspect eligible nearby pickup/delivery tasks matching your vehicle capacity, and claim stock safely."
      quickLinks={[
        { label: 'My Active Tasks →', to: '/volunteer/tasks' },
        { label: 'Sample Task →', to: '/volunteer/tasks/T101' },
      ]}
      endpoints={[
        { method: 'PATCH', path: '/volunteers/status' },
        { method: 'POST', path: '/reservations' },
        { method: 'GET', path: '/volunteers/tasks' },
      ]}
      nextTasks={[
        'Add AVAILABLE / OFFLINE status toggle updating GSI3.',
        'Send Idempotency-Key header on Claim/Reserve and render 409 conflict alerts cleanly.',
      ]}
    />
  );
}

export function VolunteerTasksPage() {
  return (
    <PhaseStubCard
      title="My Assigned Tasks"
      phaseBadge="Phase 0 Shell · Phase 2 Target"
      description="View active reservations, countdown until reservation expiry, QR pickup scan, and shelter drop-off routing."
      quickLinks={[{ label: '← Dispatch Feed', to: '/volunteer' }]}
      endpoints={[
        { method: 'GET', path: '/volunteers/tasks' },
        { method: 'POST', path: '/reservations/:id/confirm' },
        { method: 'POST', path: '/reservations/:id/cancel' },
      ]}
      nextTasks={[
        'Show reservation expiry timer to prevent unintended timeouts.',
        'Integrate multi-stop route display from POST /routes/optimize.',
      ]}
    />
  );
}

export function VolunteerTaskDetailPage() {
  const { id } = useParams();
  return (
    <PhaseStubCard
      title={`Delivery Task — ${id ?? 'Unknown'}`}
      phaseBadge="Phase 0 Shell · Phase 2 Target"
      description="Scan bundle QR token at pickup to move stock from reserved to pickedUp, then complete delivery at the shelter."
      quickLinks={[{ label: '← My Active Tasks', to: '/volunteer/tasks' }]}
      endpoints={[
        { method: 'POST', path: '/deliveries/:id/pickup' },
        { method: 'POST', path: '/deliveries/:id/complete' },
        { method: 'POST', path: '/routes/optimize' },
      ]}
      nextTasks={[
        'Add QR scanner + fallback token input for pickup verification.',
        'Handle 409 ALREADY_SCANNED responses without retrying double-scans.',
      ]}
    />
  );
}
