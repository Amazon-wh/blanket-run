import { useParams } from 'react-router-dom';
import { PhaseStubCard } from '../../components/PhaseStubCard';

export function DonorOverviewPage() {
  return (
    <PhaseStubCard
      title="Donor Portal — Submit Winter Relief Goods"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Create blanket and jacket donations, request a presigned S3 upload URL for item photos, and schedule pickup or centre drop-off."
      quickLinks={[
        { label: 'View My Donations →', to: '/donor/donations' },
        { label: 'Sample Donation Detail →', to: '/donor/donations/D101' },
      ]}
      endpoints={[
        { method: 'POST', path: '/donations/upload-url' },
        { method: 'POST', path: '/donations' },
        { method: 'GET', path: '/donations/my' },
      ]}
      nextTasks={[
        'Build donation intake form (itemType, quantity, condition, fulfilmentMethod).',
        'Wire direct-to-S3 PUT upload using presigned URL from Track D.',
        'Display live donation status badges (CREATED -> VERIFIED -> ADDED_TO_INVENTORY).',
      ]}
    />
  );
}

export function DonorDonationsPage() {
  return (
    <PhaseStubCard
      title="My Donations"
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Track all submitted donations, verification timestamps, and assigned collection centre."
      quickLinks={[{ label: '← Back to Donor Overview', to: '/donor' }]}
      endpoints={[
        { method: 'GET', path: '/donations/my' },
        { method: 'GET', path: '/donations/:id' },
      ]}
      nextTasks={[
        'Fetch donor records from GET /donations/my via apiClient.',
        'Link each row to /donor/donations/:id for timeline inspection.',
      ]}
    />
  );
}

export function DonorDonationDetailPage() {
  const { id } = useParams();
  return (
    <PhaseStubCard
      title={`Donation Detail — ${id ?? 'Unknown'}`}
      phaseBadge="Phase 0 Shell · Phase 1 Target"
      description="Inspect verified item quantities, photo thumbnails, and custody events for a single donation."
      quickLinks={[{ label: '← All My Donations', to: '/donor/donations' }]}
      endpoints={[{ method: 'GET', path: `/donations/${id ?? ':id'}` }]}
      nextTasks={[
        'Render Donation EVENT# timeline from DynamoDB.',
        'Display verified vs submitted item discrepancies if any.',
      ]}
    />
  );
}
