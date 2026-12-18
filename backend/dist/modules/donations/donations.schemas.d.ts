import { z } from 'zod';
export declare const createDonationSchema: z.ZodEffects<z.ZodObject<{
    items: z.ZodArray<z.ZodObject<{
        itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
        quantity: z.ZodNumber;
        condition: z.ZodEnum<["NEW", "GOOD", "FAIR"]>;
    }, "strict", z.ZodTypeAny, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }>, "many">;
    fulfilmentMethod: z.ZodEnum<["PICKUP", "DROP_OFF"]>;
    pickupLocation: z.ZodOptional<z.ZodObject<{
        latitude: z.ZodNumber;
        longitude: z.ZodNumber;
    }, "strict", z.ZodTypeAny, {
        latitude: number;
        longitude: number;
    }, {
        latitude: number;
        longitude: number;
    }>>;
    photos: z.ZodOptional<z.ZodArray<z.ZodObject<{
        objectKey: z.ZodString;
        contentType: z.ZodOptional<z.ZodEnum<["image/jpeg", "image/png", "image/webp"]>>;
    }, "strict", z.ZodTypeAny, {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }, {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }>, "many">>;
    notes: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    fulfilmentMethod: "PICKUP" | "DROP_OFF";
    pickupLocation?: {
        latitude: number;
        longitude: number;
    } | undefined;
    photos?: {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }[] | undefined;
    notes?: string | undefined;
}, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    fulfilmentMethod: "PICKUP" | "DROP_OFF";
    pickupLocation?: {
        latitude: number;
        longitude: number;
    } | undefined;
    photos?: {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }[] | undefined;
    notes?: string | undefined;
}>, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    fulfilmentMethod: "PICKUP" | "DROP_OFF";
    pickupLocation?: {
        latitude: number;
        longitude: number;
    } | undefined;
    photos?: {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }[] | undefined;
    notes?: string | undefined;
}, {
    items: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    fulfilmentMethod: "PICKUP" | "DROP_OFF";
    pickupLocation?: {
        latitude: number;
        longitude: number;
    } | undefined;
    photos?: {
        objectKey: string;
        contentType?: "image/jpeg" | "image/png" | "image/webp" | undefined;
    }[] | undefined;
    notes?: string | undefined;
}>;
export declare const verifyDonationSchema: z.ZodObject<{
    centerId: z.ZodString;
    acceptedItems: z.ZodArray<z.ZodObject<{
        itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
        quantity: z.ZodNumber;
        condition: z.ZodEnum<["NEW", "GOOD", "FAIR"]>;
    }, "strict", z.ZodTypeAny, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }>, "many">;
    rejectedItems: z.ZodDefault<z.ZodArray<z.ZodObject<{
        itemType: z.ZodEnum<["BLANKET", "JACKET"]>;
        quantity: z.ZodNumber;
        reason: z.ZodOptional<z.ZodString>;
    }, "strict", z.ZodTypeAny, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        reason?: string | undefined;
    }, {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        reason?: string | undefined;
    }>, "many">>;
    verificationNotes: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    centerId: string;
    acceptedItems: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    rejectedItems: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        reason?: string | undefined;
    }[];
    verificationNotes?: string | undefined;
}, {
    centerId: string;
    acceptedItems: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        condition: "NEW" | "GOOD" | "FAIR";
    }[];
    rejectedItems?: {
        itemType: "BLANKET" | "JACKET";
        quantity: number;
        reason?: string | undefined;
    }[] | undefined;
    verificationNotes?: string | undefined;
}>;
export declare const updateDonationStatusSchema: z.ZodObject<{
    status: z.ZodEnum<["CREATED", "PICKUP_SCHEDULED", "COLLECTED", "DROPPED_OFF", "VERIFIED", "REJECTED", "ADDED_TO_INVENTORY"]>;
    centerId: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    status: "CREATED" | "PICKUP_SCHEDULED" | "COLLECTED" | "DROPPED_OFF" | "VERIFIED" | "REJECTED" | "ADDED_TO_INVENTORY";
    centerId?: string | undefined;
    reason?: string | undefined;
}, {
    status: "CREATED" | "PICKUP_SCHEDULED" | "COLLECTED" | "DROPPED_OFF" | "VERIFIED" | "REJECTED" | "ADDED_TO_INVENTORY";
    centerId?: string | undefined;
    reason?: string | undefined;
}>;
