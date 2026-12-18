import { z } from 'zod';
import { ITEM_TYPES, REQUEST_URGENCIES } from '../../types/common.types';
import { paginationQuerySchema } from '../../utils/validation';

const contactSchema = z
  .object({
    contactPerson: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().min(5).max(32).optional(),
    email: z.string().trim().email().max(160).optional(),
  })
  .strict();

export const createShelterSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    location: z.string().trim().min(2).max(300),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    contact: contactSchema.optional(),
    operatorUserId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const requestItemInputSchema = z
  .object({
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(100000),
  })
  .strict();

function ensureUniqueItemTypes(
  items: Array<{ itemType: string }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.itemType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items', index, 'itemType'],
        message: `Duplicate itemType ${item.itemType} in request`,
      });
    }
    seen.add(item.itemType);
  });
}

export const createRequestSchema = z
  .object({
    items: z.array(requestItemInputSchema).min(1).max(10),
    urgency: z.enum(REQUEST_URGENCIES),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    ensureUniqueItemTypes(data.items, ctx);
  });

export const updateRequestSchema = z
  .object({
    items: z.array(requestItemInputSchema).min(1).max(10).optional(),
    urgency: z.enum(REQUEST_URGENCIES).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.items === undefined &&
      data.urgency === undefined &&
      data.notes === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one field (items, urgency, or notes) must be provided',
      });
    }
    if (data.items) {
      ensureUniqueItemTypes(data.items, ctx);
    }
  });

export const cancelRequestSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .strict();

export const openRequestsQuerySchema = paginationQuerySchema
  .extend({
    urgency: z.enum(REQUEST_URGENCIES).optional(),
    itemType: z.enum(ITEM_TYPES).optional(),
  })
  .strict();
