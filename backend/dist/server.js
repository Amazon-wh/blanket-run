"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const app_1 = require("./app");
const env_1 = require("./config/env");
const logger_1 = require("./utils/logger");
function startServer() {
    const env = (0, env_1.getEnv)();
    const server = app_1.app.listen(env.PORT, () => {
        logger_1.logger.info('Blanket Run backend server started', {
            port: env.PORT,
            environment: env.NODE_ENV,
            awsRegion: env.AWS_REGION,
            dynamoTable: env.DYNAMODB_TABLE,
        });
    });
    const shutdown = (signal) => {
        logger_1.logger.info('Shutdown signal received, closing HTTP server', { signal });
        server.close((err) => {
            if (err) {
                logger_1.logger.error('Error while closing HTTP server', {
                    error: err.message,
                });
                process.exit(1);
            }
            logger_1.logger.info('HTTP server closed cleanly');
            process.exit(0);
        });
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}
startServer();
//# sourceMappingURL=server.js.map