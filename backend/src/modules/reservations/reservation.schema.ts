import { z } from 'zod';
import { ITEM_TYPES } from '../../types/common.types';

const idString = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Identifier contains invalid characters');

export const createReservationSchema = z
  .object({
    centerId: idString,
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(10000),
    requestId: idString,
    bundleId: idString.optional(),
    volunteerId: idString.optional(),
  })
  .strict();

export const cancelReservationSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .strict();
