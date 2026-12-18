/**
 * Encodes a latitude/longitude pair into a standard base32 geohash string
 * for GSI2 / GSI3 profile indexing. Neighbor-cell expansion and Haversine
 * radius filtering belong to Track C.
 */
export declare function encodeGeohash(latitude: number, longitude: number, precision?: number): string;
