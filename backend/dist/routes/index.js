"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApiRouter = createApiRouter;
const express_1 = require("express");
const auth_routes_1 = require("../modules/auth/auth.routes");
function createApiRouter(options) {
    const router = (0, express_1.Router)();
    router.get('/health', (_req, res) => {
        res.status(200).json({
            success: true,
            service: 'blanket-run-backend',
            status: 'healthy',
            timestamp: new Date().toISOString(),
        });
    });
    router.use('/auth', (0, auth_routes_1.createAuthRouter)(options?.tokenVerifier));
    return router;
}
//# sourceMappingURL=index.js.map