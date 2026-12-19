import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../components/ui/surfaces';
import { getAnalyticsSnapshot, type AnalyticsSnapshot } from '../../services/analyticsService';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import type { MapDelivery } from '../../services/adminService';

const TRANSIT_LIMIT_MS = 2 * 60 * 60 * 1000;

export function OperationsAlerts({ deliveries, outlook }: {
  deliveries: MapDelivery[];
  outlook?: AnalyticsSnapshot['demandIntelligence'];
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const [revision, setRevision] = useState(0);
  const [loadedOutlook, setLoadedOutlook] = useState<AnalyticsSnapshot['demandIntelligence']>([]);
  useRealtimeRefresh(() => setRevision((value) => value + 1),
    ['inventory.updated', 'request.created', 'request.updated', 'emergency.created', 'delivery.status']);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (outlook) return;
    let current = true;
    void getAnalyticsSnapshot().then((snapshot) => {
      if (current) setLoadedOutlook(snapshot.demandIntelligence);
    }).catch(() => { if (current) setLoadedOutlook([]); });
    return () => { current = false; };
  }, [outlook, revision]);

  const shortages = (outlook ?? loadedOutlook).filter((row) => row.urgencyBand === 'CRITICAL' && row.outstanding > 0);
  const delayed = deliveries.filter((row) => {
    if (row.status === 'ASSIGNED' || row.status === 'PICKUP_PENDING') return Date.parse(row.expiresAt) <= now;
    return row.status === 'IN_TRANSIT' &&
      Date.parse(row.pickedUpAt ?? row.updatedAt ?? '') + TRANSIT_LIMIT_MS <= now;
  });
  if (!shortages.length && !delayed.length) return null;

  return <Alert role="status">
    {shortages.map((row) => <p key={row.itemType}>{t('Critical shortage: {{item}}', { item: t(row.itemType) })}</p>)}
    {delayed.length > 0 && <p>{t('Delayed deliveries: {{count}}', { count: delayed.length })}</p>}
  </Alert>;
}
