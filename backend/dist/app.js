"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
exports.createApp = createApp;
const cors_1 = __importDefault(require("cors"));
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const env_1 = require("./config/env");
const errorHandler_1 = require("./middleware/errorHandler");
const notFound_1 = require("./middleware/notFound");
const requestId_1 = require("./middleware/requestId");
const routes_1 = require("./routes");
const ApiError_1 = require("./utils/ApiError");
function createApp(options) {
    const env = (0, env_1.getEnv)();
    const app = (0, express_1.default)();
    app.disable('x-powered-by');
    app.set('trust proxy', 1);
    app.use((0, helmet_1.default)());
    app.use((0, cors_1.default)({
        origin: (origin, callback) => {
            // Allow requests without an Origin header (e.g., server-to-server, curl, API Gateway health checks)
            if (!origin) {
                callback(null, true);
                return;
            }
            if (env.FRONTEND_ORIGINS.includes('*') ||
                env.FRONTEND_ORIGINS.includes(origin)) {
                callback(null, true);
                return;
            }
            callback(ApiError_1.ApiError.forbidden('Origin not allowed by CORS policy'));
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
        maxAge: 600,
    }));
    app.use(requestId_1.requestIdMiddleware);
    app.use(express_1.default.json({ limit: '100kb' }));
    app.use(express_1.default.urlencoded({ extended: false, limit: '100kb' }));
    app.use('/api/v1', (0, routes_1.createApiRouter)({
        tokenVerifier: options?.tokenVerifier,
        dynamoRepository: options?.dynamoRepository,
    }));
    if (options?.mountExtraRoutes) {
        options.mountExtraRoutes(app);
    }
    app.use(notFound_1.notFoundMiddleware);
    app.use(errorHandler_1.errorHandler);
    return app;
}
exports.app = createApp();
//# sourceMappingURL=app.js.map