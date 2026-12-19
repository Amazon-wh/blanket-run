# BlanketRun Phase 5 — Observability, Rate Limiting & Security Hardening

## 1. Structured JSON Logging & Request Correlation
- `backend/src/utils/requestContext.ts` uses Node.js `AsyncLocalStorage` to propagate `awsRequestId`, `requestId`, `route`, and `method`.
- `backend/src/utils/logger.ts` emits single-line JSON with `timestamp`, uppercase `level`, `message`, `service`, `environment`, and request correlation fields, while redacting tokens, auth headers, API keys, private keys, and exact GPS coordinates.
- Wired across all Lambda entry points (`lambda.ts`, `expiry.ts`, `websocket.ts`, `streamProcessor.ts`, `eventProcessor.ts`) and Express `requestIdMiddleware` (logs `statusCode` and `durationMs` on finish).

## 2. Health Checks (Liveness vs Readiness)
- `GET /api/v1/health` (**liveness**): fast, zero DB calls, returns `200` when Express/Lambda can execute.
- `GET /api/v1/health/ready` (**readiness**, authenticated): verifies DynamoDB access with a 2.5s timeout; returns `200` or generic `503 SERVICE_UNAVAILABLE` without exposing internal error details or table ARNs.

## 3. Rate Limiting (API Gateway + DynamoDB)
- **Layer 1 — API Gateway throttling (`infrastructure/template.yaml`):**
  - `ApiThrottleRateLimit` (default `50` req/s) and `ApiThrottleBurstLimit` (default `100`).
  - `GET /api/v1/health`: `20` req/s, burst `50`.
  - Override via `--parameter-overrides ApiThrottleRateLimit=<N> ApiThrottleBurstLimit=<M>`.
- **Layer 2 — DynamoDB-backed distributed rate limiting (`backend/src/middleware/rateLimit.ts`):**
  - Enabled automatically in production (`NODE_ENV === 'production'`); zero in-memory counters.
  - Key: `PK: RATELIMIT#<category>#<sha256_prefix>`, `SK: WINDOW#<windowStartSec>`.
  - Atomic conditional `UpdateItem` (`attribute_not_exists(#count) OR #count < :limit`) ensures correctness across concurrent Lambda instances and window boundaries without relying on instant TTL deletion.
  - Invoked inside `authenticate()` after JWT verification so authenticated requests use verified `req.user.userId` (independent buckets for users sharing a NAT IP), while missing/invalid auth requests use IP-based `auth` limiting (ignoring any client-supplied user ID headers or query params).
  - Returns `429 Too Many Requests` with `Retry-After`, `X-RateLimit-Limit`, and `X-RateLimit-Remaining`.
  - Fails **closed** (`503 SERVICE_UNAVAILABLE`) on DynamoDB storage errors.
  - Default limits (per 60s window): `auth` `30`, `expensive` (`/health/ready`, `/matching/recommend`, `/nearby`, `/centres/nearby`, `/volunteers/nearby`, `/donations/upload-url`, `/routes/optimize`) `20`, `writes` `60`, `general` `120`.
  - Liveness `GET /api/v1/health` remains exempt from application-level rate limiting; `GET /api/v1/health/ready` is protected under the `expensive` category.
  - **Known fixed-window limitation:** A client can potentially consume the full limit immediately before a window boundary and another full limit immediately after it (up to 2× across the boundary). This is accepted for v1, with API Gateway token-bucket throttling providing an additional protection layer.

## 4. Lambda Bundle Optimization
- All 5 Lambda functions (`ApiFunction`, `ExpiryFunction`, `WebSocketFunction`, `StreamProcessorFunction`, `EventProcessorFunction`) enable esbuild `Minify: true`, `Sourcemap: false`, and `TreeShaking: true`.
- Actual cold-start latency impact must be measured after AWS deployment (bundle size alone does not prove cold-start improvement).

## 5. IAM Least-Privilege Summary
- Every Lambda role scopes permissions to explicit resource ARNs (`Table.Arn`, `GSI1`–`GSI3`, `${UploadBucket.Arn}/*`, `${WebSocketApi}/dev/POST/@connections/*`, `DomainEventBus.Arn`, DLQ ARNs, default `geo-routes` provider). Zero `Resource: "*"`.
- `DynamoRateLimiter` reuses `dynamodb:UpdateItem` on `Table.Arn` already granted to `ApiFunctionRole`.

## 6. Secrets & Frontend Security
- Zero `.env` files tracked in Git (only `.env.example`).
- `frontend/vite.config.ts` explicitly sets `build.sourcemap: false`.
- `VITE_*` variables contain only public client identifiers (API URL, WebSocket URL, Cognito User Pool ID, public App Client ID without client secret).
