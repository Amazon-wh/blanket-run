import { PhaseStubCard } from '../../components/PhaseStubCard';

export function AdminOverviewPage() {
  return (
    <PhaseStubCard
      title="Admin Operations Overview"
      phaseBadge="Phase 0 Shell · Phase 3 Target"
      description="Central hub for winter-relief coordination: launch the live operations map, review matching recommendations, and handle emergency shortages."
      quickLinks={[
        { label: 'Open Logistics Map →', to: '/admin/map' },
        { label: 'Open Requests →', to: '/admin/requests' },
        { label: 'Analytics →', to: '/admin/analytics' },
      ]}
      endpoints={[
        { method: 'GET', path: '/admin/map-data' },
        { method: 'GET', path: '/admin/analytics' },
        { method: 'POST', path: '/admin/emergency' },
      ]}
      nextTasks={[
        'Surface live KPI bar (available, reserved, in-transit, delivered).',
        'Connect emergency dispatch alerts via real-time WebSocket stream.',
      ]}
    />
  );
}

export function AdminMapPage() {
  return (
    <PhaseStubCard
      title="Admin Logistics Command Map"
      phaseBadge="Phase 0 Shell · Phase 3 Target"
      description="Interactive Leaflet + OpenStreetMap dashboard with filterable layers (centres, shelters, volunteers, active deliveries) and clickable matching drawers."
      quickLinks={[
        { label: 'Open Requests →', to: '/admin/requests' },
        { label: 'Deliveries →', to: '/admin/deliveries' },
      ]}
      endpoints={[
        { method: 'GET', path: '/admin/map-data' },
        { method: 'POST', path: '/matching/recommend' },
        { method: 'POST', path: '/dispatch/assign' },
        { method: 'POST', path: '/routes/optimize' },
      ]}
      nextTasks={[
        'Mount Leaflet map with layer toggles & urgency/itemType filters.',
        'Render side drawer displaying ranked matching candidates + score breakdown.',
        'Allow admin approve/override dispatch and emergency escalation.',
      ]}
    />
  );
}

export function AdminRequestsPage() {
  return (
    <PhaseStubCard
      title="Admin — Open & Reallocation Requests"
      phaseBadge="Phase 0 Shell · Phase 3 Target"
      description="Triage critical shelter requests, inspect outstanding quantities, and approve mid-flight reallocations."
      quickLinks={[{ label: '← Command Map', to: '/admin/map' }]}
      endpoints={[
        { method: 'GET', path: '/requests/open' },
        { method: 'POST', path: '/matching/recommend' },
        { method: 'POST', path: '/dispatch/reassign' },
      ]}
      nextTasks={[
        'Sort requests by urgency and waiting time.',
        'Highlight requests flagged for reallocation after shelter quantity edits.',
      ]}
    />
  );
}

export function AdminInventoryPage() {
  return (
    <PhaseStubCard
      title="Admin — Network Inventory"
      phaseBadge="Phase 0 Shell · Phase 3 Target"
      description="Cross-centre visibility into blanket and jacket stock states (available, reserved, pickedUp, delivered) and surplus/shortage balance."
      quickLinks={[{ label: '← Command Map', to: '/admin/map' }]}
      endpoints={[
        { method: 'GET', path: '/centres' },
        { method: 'GET', path: '/centres/:id/inventory' },
      ]}
      nextTasks={[
        'Display per-centre stock matrix verifying totalReceived invariant.',
        'Flag low-stock centres using rule-based days-remaining bands.',
      ]}
    />
  );
}

export function AdminDeliveriesPage() {
  return (
    <PhaseStubCard
      title="Admin — Active Deliveries & Overrides"
      phaseBadge="Phase 0 Shell · Phase 3 Target"
      description="Monitor assigned, in-transit, and exception deliveries with full audit trail of manual reassignments."
      quickLinks={[{ label: '← Command Map', to: '/admin/map' }]}
      endpoints={[
        { method: 'POST', path: '/dispatch/assign' },
        { method: 'POST', path: '/dispatch/reassign' },
      ]}
      nextTasks={[
        'Build delivery timeline drawer showing QR pickup & receipt timestamps.',
        'Provide manual volunteer reassignment workflow with mandatory audit reason.',
      ]}
    />
  );
}

export function AdminAnalyticsPage() {
  return (
    <PhaseStubCard
      title="Admin — Impact & Operations Analytics"
      phaseBadge="Phase 0 Shell · Phase 4 Target"
      description="Track fulfilment rates, median allocation/delivery durations, unfulfilled demand by item type, and rule-based stockout estimates."
      quickLinks={[{ label: '← Command Map', to: '/admin/map' }]}
      endpoints={[{ method: 'GET', path: '/admin/analytics' }]}
      nextTasks={[
        'Render stock-state summary cards (never counting reserved as delivered).',
        'Display rule-based estimatedDaysRemaining urgency bands per shelter/centre.',
      ]}
    />
  );
}
