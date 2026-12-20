import { z } from 'zod';
export declare const upsertVolunteerProfileSchema: z.ZodObject<{
    name: z.ZodString;
    location: z.ZodString;
    latitude: z.ZodNumber;
    longitude: z.ZodNumber;
    vehicleType: z.ZodEnum<["FOOT", "BICYCLE", "MOTORCYCLE", "CAR", "VAN", "TRUCK"]>;
    carryingCapacity: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    vehicleType: "FOOT" | "BICYCLE" | "MOTORCYCLE" | "CAR" | "VAN" | "TRUCK";
    carryingCapacity: number;
}, {
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    vehicleType: "FOOT" | "BICYCLE" | "MOTORCYCLE" | "CAR" | "VAN" | "TRUCK";
    carryingCapacity: number;
}>;
export declare const updateVolunteerStatusSchema: z.ZodEffects<z.ZodObject<{
    status: z.ZodEnum<["AVAILABLE", "OFFLINE"]>;
    latitude: z.ZodOptional<z.ZodNumber>;
    longitude: z.ZodOptional<z.ZodNumber>;
}, "strict", z.ZodTypeAny, {
    status: "AVAILABLE" | "OFFLINE";
    latitude?: number | undefined;
    longitude?: number | undefined;
}, {
    status: "AVAILABLE" | "OFFLINE";
    latitude?: number | undefined;
    longitude?: number | undefined;
}>, {
    status: "AVAILABLE" | "OFFLINE";
    latitude?: number | undefined;
    longitude?: number | undefined;
}, {
    status: "AVAILABLE" | "OFFLINE";
    latitude?: number | undefined;
    longitude?: number | undefined;
}>;
