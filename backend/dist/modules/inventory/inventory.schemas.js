"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.addStockSchema = void 0;
const zod_1 = require("zod");
const common_types_1 = require("../../types/common.types");
exports.addStockSchema = zod_1.z
    .object({
    itemType: zod_1.z.enum(common_types_1.ITEM_TYPES),
    quantity: zod_1.z.number().int().min(1).max(100000),
    sourceType: zod_1.z.enum(['DONATION', 'ADJUSTMENT']),
    sourceId: zod_1.z
        .string()
        .trim()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_:-]+$/, 'sourceId contains invalid characters'),
    reason: zod_1.z.string().trim().min(3).max(500),
})
    .strict();
//# sourceMappingURL=inventory.schemas.js.map