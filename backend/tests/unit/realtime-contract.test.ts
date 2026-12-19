import { describe, expect, it } from 'vitest';
import { createEventEnvelope } from '../../src/modules/realtime/realtime.service';
import {
  expandRealtimeEventTypes,
  parseRealtimeMessage,
  shouldTriggerRefresh,
} from '../../../frontend/src/services/realtimeContract';

describe('Backend/Frontend Realtime Contract & Semantics', () => {
  it('parses the canonical backend envelope and preserves payload, timestamp, and version', () => {
    const envelope = createEventEnvelope(
      'donation.changed',
      { donationId: 'D-101', status: 'VERIFIED' },
      { eventId: 'ev-101', timestamp: '2026-12-20T00:00:00.000Z', version: 1 },
    );

    const parsed = parseRealtimeMessage(JSON.stringify(envelope));
    expect(parsed).toEqual({
      eventId: 'ev-101',
      timestamp: '2026-12-20T00:00:00.000Z',
      version: 1,
      type: 'donation.changed',
      data: { donationId: 'D-101', status: 'VERIFIED' },
    });
  });

  it('accepts legacy `type` envelope and rejects malformed messages safely', () => {
    const legacy = parseRealtimeMessage(
      JSON.stringify({
        eventId: 'ev-legacy',
        type: 'inventory.updated',
        timestamp: '2026-12-20T00:00:00.000Z',
        version: 1,
        data: { centerId: 'C101' },
      }),
    );
    expect(legacy?.type).toBe('inventory.updated');

    const malformedCases = [
      'not-json',
      '[]',
      '{}',
      JSON.stringify({ eventId: '', event: 'donation.changed', timestamp: 't', version: 1, data: {} }),
      JSON.stringify({ eventId: 'e1', timestamp: 't', version: 1, data: {} }),
      JSON.stringify({ eventId: 'e1', event: 'donation.changed', timestamp: 't', version: 0, data: {} }),
      JSON.stringify({ eventId: 'e1', event: 'donation.changed', timestamp: 't', version: 1, data: 'bad' }),
      JSON.stringify({ eventId: 'e1', event: 'donation.changed', timestamp: 't', version: 1, data: null }),
    ];
    for (const raw of malformedCases) {
      expect(parseRealtimeMessage(raw)).toBeNull();
    }
  });

  it('distinguishes shelter.request.changed subtypes using operation and urgency', () => {
    // Routine INSERT -> request.created only (no request.updated, no emergency.created)
    const routineInsert = expandRealtimeEventTypes('shelter.request.changed', {
      operation: 'INSERT',
      urgency: 'MEDIUM',
    });
    expect(routineInsert).toContain('request.created');
    expect(routineInsert).not.toContain('request.updated');
    expect(routineInsert).not.toContain('emergency.created');

    // Critical INSERT -> request.created + emergency.created
    const criticalInsert = expandRealtimeEventTypes('shelter.request.changed', {
      operation: 'INSERT',
      urgency: 'CRITICAL',
    });
    expect(criticalInsert).toContain('request.created');
    expect(criticalInsert).toContain('emergency.created');

    // Routine MODIFY -> request.updated only (no request.created, no emergency.created)
    const routineModify = expandRealtimeEventTypes('shelter.request.changed', {
      operation: 'MODIFY',
      urgency: 'HIGH',
    });
    expect(routineModify).toContain('request.updated');
    expect(routineModify).not.toContain('request.created');
    expect(routineModify).not.toContain('emergency.created');

    // Critical REMOVE must NEVER emit emergency.created (only request.updated)
    const criticalRemove = expandRealtimeEventTypes('shelter.request.changed', {
      operation: 'REMOVE',
      urgency: 'CRITICAL',
    });
    expect(criticalRemove).toContain('request.updated');
    expect(criticalRemove).not.toContain('request.created');
    expect(criticalRemove).not.toContain('emergency.created');

    // Critical MODIFY without previousUrgency must not falsely re-emit emergency.created
    const criticalModify = expandRealtimeEventTypes('shelter.request.changed', {
      operation: 'MODIFY',
      urgency: 'CRITICAL',
    });
    expect(criticalModify).toContain('request.updated');
    expect(criticalModify).not.toContain('emergency.created');
  });

  it('does not falsely emit delivery events for reservation.changed and distinguishes delivery subtypes', () => {
    // reservation.changed affects inventory, NOT delivery.assigned / delivery.status
    const reservationTypes = expandRealtimeEventTypes('reservation.changed', {
      operation: 'INSERT',
      status: 'ACTIVE',
    });
    expect(reservationTypes).toContain('reservation.changed');
    expect(reservationTypes).toContain('inventory.updated');
    expect(reservationTypes).not.toContain('delivery.assigned');
    expect(reservationTypes).not.toContain('delivery.status');

    // delivery INSERT -> delivery.assigned only
    const deliveryInsert = expandRealtimeEventTypes('delivery.changed', {
      operation: 'INSERT',
      status: 'ASSIGNED',
    });
    expect(deliveryInsert).toContain('delivery.assigned');
    expect(deliveryInsert).not.toContain('delivery.status');

    // delivery MODIFY with status='ASSIGNED' (no previousStatus in payload) must NOT re-emit delivery.assigned
    const deliveryReModifyAssigned = expandRealtimeEventTypes('delivery.changed', {
      operation: 'MODIFY',
      status: 'ASSIGNED',
    });
    expect(deliveryReModifyAssigned).toContain('delivery.status');
    expect(deliveryReModifyAssigned).not.toContain('delivery.assigned');

    // delivery MODIFY -> delivery.status (not delivery.assigned)
    const deliveryTransit = expandRealtimeEventTypes('delivery.changed', {
      operation: 'MODIFY',
      status: 'IN_TRANSIT',
    });
    expect(deliveryTransit).toContain('delivery.status');
    expect(deliveryTransit).not.toContain('delivery.assigned');

    // delivery without operation/ASSIGNED falls back safely to delivery.status (never delivery.assigned)
    const deliveryUnknownOp = expandRealtimeEventTypes('delivery.changed', {
      status: 'DELIVERED',
    });
    expect(deliveryUnknownOp).toContain('delivery.status');
    expect(deliveryUnknownOp).not.toContain('delivery.assigned');
  });

  it('routes events accurately to Admin Map, Volunteer, Shelter, and Centre subscriptions', () => {
    const parse = (event: string, data: Record<string, unknown> = {}) =>
      parseRealtimeMessage(JSON.stringify(createEventEnvelope(event, data)))!;

    const adminMapSubs = new Set([
      'heatmap.updated', 'inventory.updated', 'request.created', 'request.updated',
      'delivery.assigned', 'delivery.status', 'emergency.created', 'volunteer.updated',
    ]);
    const emergencyOnlySubs = new Set(['emergency.created']);
    const volunteerSubs = new Set([
      'delivery.assigned', 'delivery.status', 'request.updated', 'inventory.updated', 'volunteer.updated',
    ]);
    const shelterSubs = new Set([
      'request.created', 'request.updated', 'delivery.status', 'emergency.created',
    ]);
    const centreSubs = new Set(['inventory.updated', 'donation.updated', 'delivery.status']);

    expect(shouldTriggerRefresh(parse('shelter.request.changed', { operation: 'INSERT', urgency: 'LOW' }), emergencyOnlySubs)).toBe(false);
    expect(shouldTriggerRefresh(parse('shelter.request.changed', { operation: 'INSERT', urgency: 'CRITICAL' }), emergencyOnlySubs)).toBe(true);
    expect(shouldTriggerRefresh(parse('reservation.changed', { operation: 'INSERT' }), volunteerSubs)).toBe(true);
    expect(shouldTriggerRefresh(parse('reservation.changed', { operation: 'INSERT' }), shelterSubs)).toBe(false);
    expect(shouldTriggerRefresh(parse('delivery.changed', { operation: 'MODIFY', status: 'IN_TRANSIT' }), adminMapSubs)).toBe(true);
    expect(shouldTriggerRefresh(parse('donation.changed', { operation: 'MODIFY' }), centreSubs)).toBe(true);
    expect(shouldTriggerRefresh(parse('donation.changed', { operation: 'MODIFY' }), shelterSubs)).toBe(false);
  });
});
