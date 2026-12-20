import { z } from 'zod';
import {
  DONATION_STATUSES,
  FULFILMENT_METHODS,
  ITEM_CONDITIONS,
  ITEM_TYPES,
} from '../../types/common.types';
import { coordinatesSchema } from '../../utils/validation';

const donationItemSchema = z
  .object({
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(10000),
    condition: z.enum(ITEM_CONDITIONS),
  })
  .strict();

const photoRefSchema = z
  .object({
    objectKey: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .regex(/^[A-Za-z0-9/._-]+$/, 'Invalid S3 object key format'),
    contentType: z
      .enum(['image/jpeg', 'image/png', 'image/webp'])
      .optional(),
  })
  .strict();

export const pickupSearchSchema = z.object({
  query: z.string().trim().min(3).max(150),
  language: z.enum(['en', 'hi']).default('en'),
}).strict();

export const createDonationSchema = z
  .object({
    items: z.array(donationItemSchema).min(1).max(20),
    fulfilmentMethod: z.enum(FULFILMENT_METHODS),
    pickupLocation: coordinatesSchema.optional(),
    pickupLabel: z.string().trim().min(1).max(300).optional(),
    photos: z.array(photoRefSchema).min(1).max(5).refine(
      (photos) => new Set(photos.map(({ objectKey }) => objectKey)).size === photos.length,
      'Photos must be distinct',
    ),
    photoOverviewLanguage: z.enum(['en', 'hi']).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.fulfilmentMethod === 'PICKUP' && !data.pickupLocation) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pickupLocation'],
        message: 'pickupLocation is required when fulfilmentMethod is PICKUP',
      });
    }
  });

const rejectedItemSchema = z
  .object({
    itemType: z.enum(ITEM_TYPES),
    quantity: z.number().int().min(1).max(10000),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const verifyDonationSchema = z
  .object({
    centerId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid centerId format'),
    acceptedItems: z.array(donationItemSchema).max(20),
    rejectedItems: z.array(rejectedItemSchema).max(20).default([]),
    verificationNotes: z.string().trim().max(500).optional(),
  })
  .strict();

export const updateDonationStatusSchema = z
  .object({
    status: z.enum(DONATION_STATUSES),
    centerId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid centerId format')
      .optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();
