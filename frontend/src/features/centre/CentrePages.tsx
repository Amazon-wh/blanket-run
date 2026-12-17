import { PhaseStubCard } from '../../components/PhaseStubCard';

export function CentreOverviewPage() {
  return (
    <PhaseStubCard
      title="Collection Centre — Verification Queue"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Verify incoming donor drop-offs and pickups, atomically add accepted quantities into centre stock, and inspect pending verifications."
      quickLinks={[
        { label: 'Centre Inventory →', to: '/centre/inventory' },
        { label: 'QR Bundles →', to: '/centre/bundles' },
      ]}
      endpoints={[
        { method: 'POST', path: '/donations/:id/verify' },
        { method: 'GET', path: '/centres/:id/inventory' },
      ]}
      nextTasks={[
        'Build verify/reject modal recording actual condition & quantity.',
        'Connect verification to atomic stock increment.',
      ]}
    />
  );
}

export function CentreInventoryPage() {
  return (
    <PhaseStubCard
      title="Centre Inventory Ledger"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Monitors totalReceived = available + reserved + pickedUp + delivered per item type with audit movement history."
      quickLinks={[{ label: '← Verification Queue', to: '/centre' }]}
      endpoints={[
        { method: 'GET', path: '/centres/:id/inventory' },
        { method: 'POST', path: '/centres/:id/stock' },
      ]}
      nextTasks={[
        'Display real-time breakdown across available, reserved, pickedUp, delivered.',
        'Provide documented adjustment dialog (DAMAGED / AUDIT_ADJUSTMENT).',
      ]}
    />
  );
}

export function CentreBundlesPage() {
  return (
    <PhaseStubCard
      title="QR-Coded Relief Bundles"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Pack verified items into traceable bundles with opaque qrTokenId labels for volunteer pickup scanning."
      quickLinks={[{ label: '← Verification Queue', to: '/centre' }]}
      endpoints={[
        { method: 'POST', path: '/bundles' },
        { method: 'GET', path: '/centres/:id/bundles' },
      ]}
      nextTasks={[
        'Render printable/scannable QR codes encoding only opaque qrTokenId.',
        'Show bundle custody state (AVAILABLE -> RESERVED -> PICKED_UP -> DELIVERED).',
      ]}
    />
  );
}
