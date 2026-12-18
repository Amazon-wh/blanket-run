"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = authenticate;
const tokenVerifier_1 = require("../services/tokenVerifier");
const ApiError_1 = require("../utils/ApiError");
/**
 * Verifies the Bearer JWT from the Authorization header and attaches
 * the verified identity (`req.user`) to the request.
 */
function authenticate(verifier) {
    return async (req, _res, next) => {
        try {
            const authHeader = req.header('authorization');
            if (!authHeader) {
                throw ApiError_1.ApiError.unauthorized('Missing Authorization header');
            }
            const parts = authHeader.split(' ');
            if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1].trim()) {
                throw ApiError_1.ApiError.unauthorized('Authorization header must use Bearer token format');
            }
            const token = parts[1].trim();
            const activeVerifier = verifier ?? (0, tokenVerifier_1.getDefaultTokenVerifier)();
            const user = await activeVerifier.verify(token);
            req.user = user;
            next();
        }
        catch (error) {
            next(error);
        }
    };
}
//# sourceMappingURL=authenticate.js.map