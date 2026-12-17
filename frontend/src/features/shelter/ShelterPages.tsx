import { useParams } from 'react-router-dom';
import { PhaseStubCard } from '../../components/PhaseStubCard';

export function ShelterOverviewPage() {
  return (
    <PhaseStubCard
      title="Shelter Portal — Urgent Supply Needs"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Submit blanket and jacket requests with urgency levels, adjust quantities as occupancy shifts, and confirm delivered bundles."
      quickLinks={[
        { label: 'Supply Requests →', to: '/shelter/requests' },
        { label: 'Sample Request →', to: '/shelter/requests/R501' },
      ]}
      endpoints={[
        { method: 'POST', path: '/shelters/:id/requests' },
        { method: 'GET', path: '/requests/open' },
      ]}
      nextTasks={[
        'Build request creation form (itemType, quantity, urgency, notes).',
        'Highlight allocated vs outstanding quantities.',
      ]}
    />
  );
}

export function ShelterRequestsPage() {
  return (
    <PhaseStubCard
      title="Shelter Supply Requests"
      phaseBadge="Phase 0 Shell · Phase 1–2 Target"
      description="Manage active requests, reduce or cancel remaining demand, and confirm physical receipt upon volunteer arrival."
      quickLinks={[{ label: '← Shelter Overview', to: '/shelter' }]}
      endpoints={[
        { method: 'PATCH', path: '/requests/:id' },
        { method: 'POST', path: '/requests/:id/cancel' },
        { method: 'POST', path: '/deliveries/:id/complete' },
      ]}
      nextTasks={[
        'Implement mid-flight requirement update form (triggers unpicked release/reallocation).',
        'Add delivery receipt confirmation modal with actual received quantity.',
      ]}
    />
  );
}

export function ShelterRequestDetailPage() {
  const { id } = useParams();
  return (
    <PhaseStubCard
      title={`Shelter Request — ${id ?? 'Unknown'}`}
      phaseBadge="Phase 0 Shell · Phase 2 Target"
      description="View active reservations, in-transit volunteer deliveries, and receipt confirmations for this request."
      quickLinks={[{ label: '← All Requests', to: '/shelter/requests' }]}
      endpoints={[
        { method: 'PATCH', path: `/requests/${id ?? ':id'}` },
        { method: 'POST', path: `/requests/${id ?? ':id'}/cancel` },
      ]}
      nextTasks={[
        'Show linked reservations and deliveries without exposing volunteer personal details.',
        'Allow shelter operator to confirm partial or full delivery.',
      ]}
    />
  );
}
