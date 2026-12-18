"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateDonationStatusSchema = exports.verifyDonationSchema = exports.createDonationSchema = void 0;
const zod_1 = require("zod");
const common_types_1 = require("../../types/common.types");
const validation_1 = require("../../utils/validation");
const donationItemSchema = zod_1.z
    .object({
    itemType: zod_1.z.enum(common_types_1.ITEM_TYPES),
    quantity: zod_1.z.number().int().min(1).max(10000),
    condition: zod_1.z.enum(common_types_1.ITEM_CONDITIONS),
})
    .strict();
const photoRefSchema = zod_1.z
    .object({
    objectKey: zod_1.z
        .string()
        .trim()
        .min(1)
        .max(512)
        .regex(/^[A-Za-z0-9/._-]+$/, 'Invalid S3 object key format'),
    contentType: zod_1.z
        .enum(['image/jpeg', 'image/png', 'image/webp'])
        .optional(),
})
    .strict();
exports.createDonationSchema = zod_1.z
    .object({
    items: zod_1.z.array(donationItemSchema).min(1).max(20),
    fulfilmentMethod: zod_1.z.enum(common_types_1.FULFILMENT_METHODS),
    pickupLocation: validation_1.coordinatesSchema.optional(),
    photos: zod_1.z.array(photoRefSchema).max(5).optional(),
    notes: zod_1.z.string().trim().max(500).optional(),
})
    .strict()
    .superRefine((data, ctx) => {
    if (data.fulfilmentMethod === 'PICKUP' && !data.pickupLocation) {
        ctx.addIssue({
            code: zod_1.z.ZodIssueCode.custom,
            path: ['pickupLocation'],
            message: 'pickupLocation is required when fulfilmentMethod is PICKUP',
        });
    }
});
const rejectedItemSchema = zod_1.z
    .object({
    itemType: zod_1.z.enum(common_types_1.ITEM_TYPES),
    quantity: zod_1.z.number().int().min(1).max(10000),
    reason: zod_1.z.string().trim().max(300).optional(),
})
    .strict();
exports.verifyDonationSchema = zod_1.z
    .object({
    centerId: zod_1.z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[A-Za-z0-9_-]+$/, 'Invalid centerId format'),
    acceptedItems: zod_1.z.array(donationItemSchema).max(20),
    rejectedItems: zod_1.z.array(rejectedItemSchema).max(20).default([]),
    verificationNotes: zod_1.z.string().trim().max(500).optional(),
})
    .strict();
exports.updateDonationStatusSchema = zod_1.z
    .object({
    status: zod_1.z.enum(common_types_1.DONATION_STATUSES),
    centerId: zod_1.z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[A-Za-z0-9_-]+$/, 'Invalid centerId format')
        .optional(),
    reason: zod_1.z.string().trim().max(500).optional(),
})
    .strict();
//# sourceMappingURL=donations.schemas.js.map