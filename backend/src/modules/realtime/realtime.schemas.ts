import { z } from 'zod';

const SAFE_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export const roomNameSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (value === 'admins') return true;
      const sep = value.indexOf(':');
      if (sep <= 0) return false;
      const prefix = value.slice(0, sep);
      const id = value.slice(sep + 1);
      return (
        (prefix === 'centre' || prefix === 'shelter' || prefix === 'volunteer') &&
        SAFE_ID_PATTERN.test(id)
      );
    },
    { message: 'Invalid realtime room name' },
  );

export const emitPayloadSchema = z.object({
  room: roomNameSchema,
  event: z.string().trim().min(1).max(120),
  data: z.unknown(),
  eventId: z.string().trim().min(1).max(128).optional(),
  version: z.number().int().min(1).max(1000).optional(),
  timestamp: z.string().datetime().optional(),
  requireDispatcher: z.boolean().optional(),
  protectVolunteerLocation: z.boolean().optional(),
});

export const wsClientMessageSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('subscribe'),
    room: roomNameSchema,
  }),
  z.object({
    action: z.literal('unsubscribe'),
    room: roomNameSchema,
  }),
  z.object({
    action: z.literal('ping'),
  }),
]);
