"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openRequestsQuerySchema = exports.cancelRequestSchema = exports.updateRequestSchema = exports.createRequestSchema = exports.createShelterSchema = void 0;
const zod_1 = require("zod");
const common_types_1 = require("../../types/common.types");
const validation_1 = require("../../utils/validation");
const contactSchema = zod_1.z
    .object({
    contactPerson: zod_1.z.string().trim().min(1).max(120).optional(),
    phone: zod_1.z.string().trim().min(5).max(32).optional(),
    email: zod_1.z.string().trim().email().max(160).optional(),
})
    .strict();
exports.createShelterSchema = zod_1.z
    .object({
    name: zod_1.z.string().trim().min(2).max(150),
    location: zod_1.z.string().trim().min(2).max(300),
    latitude: zod_1.z.number().finite().min(-90).max(90),
    longitude: zod_1.z.number().finite().min(-180).max(180),
    contact: contactSchema.optional(),
    operatorUserId: zod_1.z.string().trim().min(1).max(128).optional(),
})
    .strict();
const requestItemInputSchema = zod_1.z
    .object({
    itemType: zod_1.z.enum(common_types_1.ITEM_TYPES),
    quantity: zod_1.z.number().int().min(1).max(100000),
})
    .strict();
function ensureUniqueItemTypes(items, ctx) {
    const seen = new Set();
    items.forEach((item, index) => {
        if (seen.has(item.itemType)) {
            ctx.addIssue({
                code: zod_1.z.ZodIssueCode.custom,
                path: ['items', index, 'itemType'],
                message: `Duplicate itemType ${item.itemType} in request`,
            });
        }
        seen.add(item.itemType);
    });
}
exports.createRequestSchema = zod_1.z
    .object({
    items: zod_1.z.array(requestItemInputSchema).min(1).max(10),
    urgency: zod_1.z.enum(common_types_1.REQUEST_URGENCIES),
    notes: zod_1.z.string().trim().max(500).optional(),
})
    .strict()
    .superRefine((data, ctx) => {
    ensureUniqueItemTypes(data.items, ctx);
});
exports.updateRequestSchema = zod_1.z
    .object({
    items: zod_1.z.array(requestItemInputSchema).min(1).max(10).optional(),
    urgency: zod_1.z.enum(common_types_1.REQUEST_URGENCIES).optional(),
    notes: zod_1.z.string().trim().max(500).optional(),
})
    .strict()
    .superRefine((data, ctx) => {
    if (data.items === undefined &&
        data.urgency === undefined &&
        data.notes === undefined) {
        ctx.addIssue({
            code: zod_1.z.ZodIssueCode.custom,
            message: 'At least one field (items, urgency, or notes) must be provided',
        });
    }
    if (data.items) {
        ensureUniqueItemTypes(data.items, ctx);
    }
});
exports.cancelRequestSchema = zod_1.z
    .object({
    reason: zod_1.z.string().trim().min(2).max(500).optional(),
})
    .strict();
exports.openRequestsQuerySchema = validation_1.paginationQuerySchema
    .extend({
    urgency: zod_1.z.enum(common_types_1.REQUEST_URGENCIES).optional(),
    itemType: zod_1.z.enum(common_types_1.ITEM_TYPES).optional(),
})
    .strict();
//# sourceMappingURL=shelters.schemas.js.map