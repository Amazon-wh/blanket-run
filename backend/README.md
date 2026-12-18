# Blanket Run — Backend (Phase 0, Track B)

Stateless, modular Node.js + TypeScript + Express backend for **Blanket Run**, supporting both local development (`src/server.ts`) and AWS Lambda via `serverless-http` (`src/lambda.ts`).

## Architecture & Module Responsibilities

- `src/app.ts` — Creates and configures the shared Express application (Helmet, strict CORS, request ID propagation, JSON body limits, `/api/v1` router, 404 handler, centralized error handler).
- `src/server.ts` — Local development HTTP server entrypoint with `dotenv` loading and graceful `SIGINT`/`SIGTERM` shutdown.
- `src/lambda.ts` — AWS Lambda entrypoint wrapping `app` via `serverless-http` (stateless, no server listener, no local filesystem dependency).
- `src/config/env.ts` — Zod-based environment configuration validation. Enforces strict required variables in `production` and prevents wildcard CORS in `production`.
- `src/config/aws.ts` — Centralized AWS SDK v3 `DynamoDBClient` initialization (supporting `DYNAMODB_ENDPOINT` for local DynamoDB).
- `src/config/dynamodb.ts` — `DynamoDBDocumentClient` setup, `BlanketRun` single-table key builders (`KeyBuilder`), GSI definitions (`GSI1`, `GSI2`, `GSI3`), and `DynamoRepository` (no table scans).
- `src/services/tokenVerifier.ts` — Cognito JWT verification using `jose` (`createRemoteJWKSet` with key caching and automatic rotation), validating signature, `issuer`, `exp`, `token_use`, `aud`/`client_id`, and role claims.
- `src/middleware/` — `authenticate.ts`, `authorize.ts`, `validate.ts`, `requestId.ts`, `notFound.ts`, `errorHandler.ts`.
- `src/modules/auth/` — `GET /api/v1/auth/me` controller, service, routes, and types.
- `src/routes/index.ts` — Central `/api/v1` route registry (`GET /api/v1/health`, `/api/v1/auth/*`).
- `src/utils/` — `ApiError.ts`, `asyncHandler.ts`, `logger.ts` (structured JSON logging with sensitive-key redaction).

## Prerequisites

- Node.js >= 20 LTS and npm

## Installation & Local Execution

```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

Verify health locally:

```bash
curl http://localhost:4000/api/v1/health
```

## Production Build

```bash
npm run build
npm start
```

## Testing

```bash
npm test
```

Runs Vitest + Supertest unit and integration tests covering environment validation, Cognito JWKS verification (using local test RSA keys via `jose`), RBAC for all 5 roles, Zod validation, error handling, and the Lambda handler.

## AWS Lambda Configuration

- **Handler**: `dist/lambda.handler`
- **Runtime**: `nodejs22.x` (or `nodejs20.x`)
- **API Gateway**: HTTP API routing `ANY /api/v1/{proxy+}` to the Lambda function.
- **Required Production Environment Variables**: `NODE_ENV=production`, `AWS_REGION`, `DYNAMODB_TABLE`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `FRONTEND_ORIGIN`.
- **Optional Overrides**: `JWT_ISSUER`, `JWT_AUDIENCE`, `LOG_LEVEL`, `DYNAMODB_ENDPOINT` (local only).

## Track D Dependencies & Limitations

- AWS infrastructure provisioning (API Gateway HTTP API, Lambda function, DynamoDB `BlanketRun` table + `GSI1`/`GSI2`/`GSI3`, Cognito User Pool + App Client + Groups, IAM execution roles) is owned by **Track D**.
- Live Cognito JWKS and live DynamoDB connectivity could not be verified in this environment without provisioned AWS resources.

### Phase 1 frontend integration

Use Cognito for live records and the role switcher for the browser-local demo.
The live centre portal looks up donations by ID. The automatic verification
queue, photo upload, QR bundles, and stock reductions are available in demo
mode while their live endpoints are pending. Live stock changes add inventory
and record an adjustment. Shelter operators need a registered shelter ID for
request creation. Live request details are available while the request is on
the open list. The portal displays every line on a multi-item request and
supports quantity changes for single-item requests.

The backend and SAM use `DYNAMODB_TABLE`, `COGNITO_USER_POOL_ID`, and
`COGNITO_CLIENT_ID`. Local Phase 0 configurations may still use `TABLE_NAME`,
`USER_POOL_ID`, and `USER_POOL_CLIENT_ID`. The current names take precedence.

## Phase 2 dispatch

The browser demo runs the full donation, request, reservation, QR pickup and receipt flow in one tab. For the API-backed flow, use a centre operator assigned to a collection centre, register a shelter from the shelter portal, and create a volunteer profile within 25 km of the pickup. Switch the volunteer to Available. After a claim, accept the task and copy or scan its bundle QR from the centre’s bundle page. Report a drop-off, then open Shelter receipts to confirm the actual quantity. Refresh the volunteer task before reporting a follow-up drop-off.

Run the transaction integration tests with a DynamoDB Local instance on port 8000. The suite creates and removes its own table on localhost.

```sh
TEST_DISPATCH_DYNAMODB_LOCAL=1 npm test
```

For local development, run a single expiry pass against the configured local table.

```sh
DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx src/local/expire-reservations.ts
```

The SAM template runs the same release workflow every minute. Check the expiry Lambda’s CloudWatch logs for failed releases or scheduler errors after deployment.

## Phase 3 dispatch rollout

The admin command map uses the existing DynamoDB table and GSIs. Before using Phase 3 against a table with existing shelters or active Phase 2 deliveries, pause dispatch writes during the upgrade and run the index backfill using a deployment operator identity with table scan and conditional write access. The API Lambda does not need scan permissions.

```sh
npx tsx src/local/backfill-dispatch-indexes.ts
PHASE3_BACKFILL=apply npx tsx src/local/backfill-dispatch-indexes.ts
npx tsx src/local/backfill-dispatch-indexes.ts
```

Use the deployment's AWS region and `DYNAMODB_TABLE` for all three commands. The final preview should report zero candidates and conflicts. The backfill adds lookup keys and does not change custody or quantities.

SAM enables Amazon Location Routes V2. Local development uses labeled straight-line estimates by default. Set `ROUTE_PROVIDER=amazon` with suitable AWS credentials to exercise the road provider locally.
