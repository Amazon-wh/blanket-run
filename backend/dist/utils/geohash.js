"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encodeGeohash = encodeGeohash;
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
/**
 * Encodes a latitude/longitude pair into a standard base32 geohash string
 * for GSI2 / GSI3 profile indexing. Neighbor-cell expansion and Haversine
 * radius filtering belong to Track C.
 */
function encodeGeohash(latitude, longitude, precision = 5) {
    let idx = 0;
    let bit = 0;
    let evenBit = true;
    let geohash = '';
    let latMin = -90.0;
    let latMax = 90.0;
    let lonMin = -180.0;
    let lonMax = 180.0;
    while (geohash.length < precision) {
        if (evenBit) {
            const lonMid = (lonMin + lonMax) / 2;
            if (longitude >= lonMid) {
                idx = idx * 2 + 1;
                lonMin = lonMid;
            }
            else {
                idx = idx * 2;
                lonMax = lonMid;
            }
        }
        else {
            const latMid = (latMin + latMax) / 2;
            if (latitude >= latMid) {
                idx = idx * 2 + 1;
                latMin = latMid;
            }
            else {
                idx = idx * 2;
                latMax = latMid;
            }
        }
        evenBit = !evenBit;
        if (++bit === 5) {
            geohash += BASE32.charAt(idx);
            bit = 0;
            idx = 0;
        }
    }
    return geohash;
}
//# sourceMappingURL=geohash.js.map