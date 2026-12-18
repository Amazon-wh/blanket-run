import { z } from 'zod';
export declare const addStockSchema: z.ZodObject<{
    itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
    quantity: z.ZodNumber;
    sourceType: z.ZodEnum<["DONATION", "ADJUSTMENT"]>;
    sourceId: z.ZodString;
    reason: z.ZodString;
}, "strict", z.ZodTypeAny, {
    reason: string;
    itemType: "BLANKET" | "JACKET";
    quantity: number;
    sourceId: string;
    sourceType: "ADJUSTMENT" | "DONATION";
}, {
    reason: string;
    itemType: "BLANKET" | "JACKET";
    quantity: number;
    sourceId: string;
    sourceType: "ADJUSTMENT" | "DONATION";
}>;
