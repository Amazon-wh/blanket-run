import { z } from 'zod';
import { VEHICLE_TYPES, VOLUNTEER_AVAILABILITY } from '../../types/common.types';

export const upsertVolunteerProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    location: z.string().trim().min(2).max(300),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    vehicleType: z.enum(VEHICLE_TYPES),
    carryingCapacity: z.number().int().min(1).max(5000),
  })
  .strict();

export const updateVolunteerStatusSchema = z
  .object({
    status: z.enum(VOLUNTEER_AVAILABILITY),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined;
    const hasLon = data.longitude !== undefined;
    if (hasLat !== hasLon) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Both latitude and longitude must be provided together',
      });
    }
  });
