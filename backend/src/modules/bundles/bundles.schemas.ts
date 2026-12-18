import { z } from 'zod';
import { ITEM_TYPES } from '../../types/common.types';

export const createBundleSchema = z
  .object({
    centerId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid centerId format'),
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(10000),
    donationId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid donationId format')
      .optional(),
  })
  .strict();
