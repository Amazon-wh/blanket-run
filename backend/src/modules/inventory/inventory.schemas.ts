import { z } from 'zod';
import { ITEM_TYPES } from '../../types/common.types';

export const addStockSchema = z
  .object({
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(100000),
    sourceType: z.enum(['DONATION', 'ADJUSTMENT']),
    sourceId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9_:-]+$/, 'sourceId contains invalid characters'),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
