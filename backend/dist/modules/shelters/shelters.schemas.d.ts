import { z } from 'zod';
export declare const createShelterSchema: z.ZodObject<{
    name: z.ZodString;
    location: z.ZodString;
    latitude: z.ZodNumber;
    longitude: z.ZodNumber;
    contact: z.ZodOptional<z.ZodObject<{
        contactPerson: z.ZodOptional<z.ZodString>;
        phone: z.ZodOptional<z.ZodString>;
        email: z.ZodOptional<z.ZodString>;
    }, "strict", z.ZodTypeAny, {
        email?: string | undefined;
        contactPerson?: string | undefined;
        phone?: string | undefined;
    }, {
        email?: string | undefined;
        contactPerson?: string | undefined;
        phone?: string | undefined;
    }>>;
    operatorUserId: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    name: string;
    latitude: number;
    longitude: number;
    location: string;
    operatorUserId?: string | undefined;
    contact?: {
        email?: string | undefined;
        contactPerson?: string | undefined;
        phone?: string | undefined;
    } | undefined;
}, {
    name: string;
    latitude: number;
    longitude: number;
    location: string;
    operatorUserId?: string | undefined;
    contact?: {
        email?: string | undefined;
        contactPerson?: string | undefined;
        phone?: string | undefined;
    } | undefined;
}>;
export declare const createRequestSchema: z.ZodEffects<z.ZodObject<{
    items: z.ZodArray<z.ZodObject<{
        itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
        quantity: z.ZodNumber;
    }, "strict", z.ZodTypeAny, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }>, "many">;
    urgency: z.ZodEnum<["CRITICAL", "HIGH", "MEDIUM", "LOW"]>;
    notes: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[];
    urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    notes?: string | undefined;
}, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[];
    urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    notes?: string | undefined;
}>, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[];
    urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    notes?: string | undefined;
}, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[];
    urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    notes?: string | undefined;
}>;
export declare const updateRequestSchema: z.ZodEffects<z.ZodObject<{
    items: z.ZodOptional<z.ZodArray<z.ZodObject<{
        itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
        quantity: z.ZodNumber;
    }, "strict", z.ZodTypeAny, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }>, "many">>;
    urgency: z.ZodOptional<z.ZodEnum<["CRITICAL", "HIGH", "MEDIUM", "LOW"]>>;
    notes: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    items?: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[] | undefined;
    notes?: string | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}, {
    items?: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[] | undefined;
    notes?: string | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}>, {
    items?: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[] | undefined;
    notes?: string | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}, {
    items?: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
    }[] | undefined;
    notes?: string | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}>;
export declare const cancelRequestSchema: z.ZodObject<{
    reason: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    reason?: string | undefined;
}, {
    reason?: string | undefined;
}>;
export declare const openRequestsQuerySchema: z.ZodObject<{
    limit: z.ZodEffects<z.ZodEffects<z.ZodOptional<z.ZodString>, number, string | undefined>, number, string | undefined>;
    cursor: z.ZodOptional<z.ZodString>;
} & {
    urgency: z.ZodOptional<z.ZodEnum<["CRITICAL", "HIGH", "MEDIUM", "LOW"]>>;
    itemType: z.ZodOptional<z.ZodEnum<["BLANKET", "JACKET"]>>;
}, "strict", z.ZodTypeAny, {
    limit: number;
    cursor?: string | undefined;
    itemType?: "BLANKET" | "JACKET" | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}, {
    limit?: string | undefined;
    cursor?: string | undefined;
    itemType?: "BLANKET" | "JACKET" | undefined;
    urgency?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
}>;
