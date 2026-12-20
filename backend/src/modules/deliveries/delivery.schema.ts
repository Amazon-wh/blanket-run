import { z } from 'zod';

export const pickupDeliverySchema = z
  .object({
    qrTokenId: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

export const completeDeliverySchema = z
  .object({
    receivedQuantity: z.number().int().min(0).max(10000),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();
