"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateVolunteerStatusSchema = exports.upsertVolunteerProfileSchema = void 0;
const zod_1 = require("zod");
const common_types_1 = require("../../types/common.types");
exports.upsertVolunteerProfileSchema = zod_1.z
    .object({
    name: zod_1.z.string().trim().min(2).max(120),
    location: zod_1.z.string().trim().min(2).max(300),
    latitude: zod_1.z.number().finite().min(-90).max(90),
    longitude: zod_1.z.number().finite().min(-180).max(180),
    vehicleType: zod_1.z.enum(common_types_1.VEHICLE_TYPES),
    carryingCapacity: zod_1.z.number().int().min(1).max(5000),
})
    .strict();
exports.updateVolunteerStatusSchema = zod_1.z
    .object({
    status: zod_1.z.enum(common_types_1.VOLUNTEER_AVAILABILITY),
    latitude: zod_1.z.number().finite().min(-90).max(90).optional(),
    longitude: zod_1.z.number().finite().min(-180).max(180).optional(),
})
    .strict()
    .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined;
    const hasLon = data.longitude !== undefined;
    if (hasLat !== hasLon) {
        ctx.addIssue({
            code: zod_1.z.ZodIssueCode.custom,
            message: 'Both latitude and longitude must be provided together',
        });
    }
});
//# sourceMappingURL=volunteers.schemas.js.map