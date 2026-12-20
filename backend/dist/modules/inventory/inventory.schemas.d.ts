import { z } from 'zod';
export declare const addStockSchema: z.ZodObject<{
    itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
    quantity: z.ZodNumber;
    sourceType: z.ZodEnum<["DONATION", "ADJUSTMENT"]>;
    sourceId: z.ZodString;
    reason: z.ZodString;
}, "strict", z.ZodTypeAny, {
    itemType: "BLANKET" | "JACKET";
    quantity: number;
    sourceId: string;
    reason: string;
    sourceType: "ADJUSTMENT" | "DONATION";
}, {
    itemType: "BLANKET" | "JACKET";
    quantity: number;
    sourceId: string;
    reason: string;
    sourceType: "ADJUSTMENT" | "DONATION";
}>;
