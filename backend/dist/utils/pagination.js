"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encodeCursor = encodeCursor;
exports.decodeCursor = decodeCursor;
const ApiError_1 = require("./ApiError");
function encodeCursor(payload) {
    if (!payload || Object.keys(payload).length === 0) {
        return undefined;
    }
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}
function decodeCursor(cursor) {
    if (!cursor) {
        return undefined;
    }
    try {
        const json = Buffer.from(cursor, 'base64url').toString('utf8');
        const parsed = JSON.parse(json);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('Invalid cursor structure');
        }
        return parsed;
    }
    catch {
        throw ApiError_1.ApiError.badRequest('Invalid pagination cursor');
    }
}
//# sourceMappingURL=pagination.js.map