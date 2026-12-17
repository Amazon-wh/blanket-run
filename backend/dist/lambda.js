"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.handler = void 0;
const serverless_http_1 = __importDefault(require("serverless-http"));
const app_1 = require("./app");
const env_1 = require("./config/env");
// Validate configuration at Lambda cold start so misconfigured deployments fail fast.
(0, env_1.getEnv)();
const serverlessHandler = (0, serverless_http_1.default)(app_1.app, {
    request: (req, _event, context) => {
        const expressReq = req;
        const lambdaContext = context;
        if (!expressReq.headers['x-request-id'] && lambdaContext?.awsRequestId) {
            expressReq.headers['x-request-id'] = lambdaContext.awsRequestId;
        }
    },
});
const handler = async (event, context) => {
    return serverlessHandler(event, context);
};
exports.handler = handler;
//# sourceMappingURL=lambda.js.map