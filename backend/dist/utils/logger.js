"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.logger = void 0;
const env_1 = require("../config/env");
const LOG_PRIORITY = {
    fatal: 60,
    error: 50,
    warn: 40,
    info: 30,
    debug: 20,
    silent: 100,
};
const REDACTED_KEYS = new Set([
    'authorization',
    'token',
    'accesstoken',
    'idtoken',
    'refreshtoken',
    'password',
    'secret',
    'aws_secret_access_key',
    'aws_session_token',
]);
function sanitizeMeta(value, depth = 0) {
    if (depth > 4 || value === null || value === undefined) {
        return value;
    }
    if (typeof value === 'string') {
        if (value.startsWith('Bearer ')) {
            return 'Bearer [REDACTED]';
        }
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeMeta(item, depth + 1));
    }
    if (typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (REDACTED_KEYS.has(k.toLowerCase())) {
                out[k] = '[REDACTED]';
            }
            else {
                out[k] = sanitizeMeta(v, depth + 1);
            }
        }
        return out;
    }
    return value;
}
function shouldLog(level) {
    try {
        const configured = (0, env_1.getEnv)().LOG_LEVEL;
        return LOG_PRIORITY[level] >= LOG_PRIORITY[configured];
    }
    catch {
        return LOG_PRIORITY[level] >= LOG_PRIORITY.info;
    }
}
function writeLog(level, message, meta) {
    if (!shouldLog(level)) {
        return;
    }
    const entry = {
        timestamp: new Date().toISOString(),
        level,
        service: 'blanket-run-backend',
        message,
    };
    if (meta && Object.keys(meta).length > 0) {
        entry.meta = sanitizeMeta(meta);
    }
    const serialized = JSON.stringify(entry);
    if (level === 'error' || level === 'fatal') {
        console.error(serialized);
    }
    else if (level === 'warn') {
        console.warn(serialized);
    }
    else {
        console.log(serialized);
    }
}
exports.logger = {
    fatal: (message, meta) => writeLog('fatal', message, meta),
    error: (message, meta) => writeLog('error', message, meta),
    warn: (message, meta) => writeLog('warn', message, meta),
    info: (message, meta) => writeLog('info', message, meta),
    debug: (message, meta) => writeLog('debug', message, meta),
};
//# sourceMappingURL=logger.js.map