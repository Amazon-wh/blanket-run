"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginationQuerySchema = exports.idParamSchema = exports.coordinatesSchema = void 0;
const zod_1 = require("zod");
exports.coordinatesSchema = zod_1.z
    .object({
    latitude: zod_1.z.number().finite().min(-90).max(90),
    longitude: zod_1.z.number().finite().min(-180).max(180),
})
    .strict();
exports.idParamSchema = zod_1.z
    .object({
    id: zod_1.z
        .string()
        .trim()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/, 'Identifier contains invalid characters'),
})
    .strict();
exports.paginationQuerySchema = zod_1.z
    .object({
    limit: zod_1.z
        .string()
        .optional()
        .transform((val) => (val === undefined ? 20 : Number(val)))
        .refine((val) => Number.isInteger(val) && val >= 1 && val <= 100, {
        message: 'limit must be an integer between 1 and 100',
    }),
    cursor: zod_1.z.string().trim().min(1).max(1024).optional(),
})
    .strict();
//# sourceMappingURL=validation.js.map