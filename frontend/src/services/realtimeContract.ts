export interface RealtimeMessage {
  eventId: string;
  timestamp: string;
  version: number;
  /** Canonical event name extracted from backend `event` (or legacy `type`). */
  type: string;
  data: Record<string, unknown>;
}

/**
 * Resolves a backend DynamoDB Stream / EventBridge domain event into ONLY the
 * semantically justified UI event names based on the event name AND payload fields
 * (`operation`, `urgency`, `status`).
 *
 * Source producers: `backend/src/modules/events/events.stream.ts`
 */
export function expandRealtimeEventTypes(
  eventName: string,
  data?: Readonly<Record<string, unknown>>,
): readonly string[] {
  const operation = typeof data?.operation === 'string' ? data.operation : undefined;
  const urgency = typeof data?.urgency === 'string' ? data.urgency : undefined;

  switch (eventName) {
    case 'donation.changed':
      return ['donation.changed', 'donation.updated'];

    case 'inventory.changed':
      return ['inventory.changed', 'inventory.updated', 'heatmap.updated'];

    case 'bundle.changed':
      return ['bundle.changed', 'inventory.updated'];

    case 'shelter.request.changed': {
      const mapped = ['shelter.request.changed', 'heatmap.updated'];
      if (operation === 'INSERT') {
        mapped.push('request.created');
        if (urgency === 'CRITICAL') {
          mapped.push('emergency.created');
        }
      } else if (operation === 'MODIFY' || operation === 'REMOVE') {
        mapped.push('request.updated');
      }
      return mapped;
    }

    case 'reservation.changed':
      // Reservations affect available/reserved stock, not delivery assignment/status directly.
      return ['reservation.changed', 'inventory.updated'];

    case 'delivery.changed': {
      const mapped = ['delivery.changed', 'heatmap.updated'];
      // Current backend DomainEventDetail has no `previousStatus`, so only INSERT
      // reliably represents a new assignment; MODIFY with status='ASSIGNED' maps to delivery.status.
      if (operation === 'INSERT') {
        mapped.push('delivery.assigned');
      } else {
        mapped.push('delivery.status');
      }
      return mapped;
    }

    case 'volunteer.changed':
      return ['volunteer.changed', 'volunteer.updated', 'heatmap.updated'];

    default:
      return [eventName];
  }
}

/**
 * Parses a raw WebSocket message from the backend canonical envelope:
 *   `{ eventId, event, timestamp, version, data }`
 * (also accepting legacy `type` when `event` is absent).
 * Returns `null` safely for malformed or unsupported shapes.
 */
export function parseRealtimeMessage(raw: string): RealtimeMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const eventId = record.eventId;
  const eventName =
    typeof record.event === 'string' && record.event.trim().length > 0
      ? record.event.trim()
      : typeof record.type === 'string' && record.type.trim().length > 0
        ? record.type.trim()
        : null;
  const timestamp = record.timestamp;
  const version = record.version;
  const data = record.data;

  if (typeof eventId !== 'string' || eventId.trim().length === 0) return null;
  if (!eventName) return null;
  if (typeof timestamp !== 'string' || timestamp.trim().length === 0) return null;
  if (typeof version !== 'number' || !Number.isFinite(version) || version < 1) return null;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;

  return {
    eventId,
    timestamp,
    version,
    type: eventName,
    data: data as Record<string, unknown>,
  };
}

export function shouldTriggerRefresh(
  message: RealtimeMessage,
  subscribedTypes: ReadonlySet<string>,
): boolean {
  return expandRealtimeEventTypes(message.type, message.data).some((candidate) =>
    subscribedTypes.has(candidate),
  );
}
