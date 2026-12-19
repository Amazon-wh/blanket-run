# BlanketRun Realtime & Async Event Infrastructure (Track D Phase 4)

## 1. Architecture Overview

- **WebSocket API (`WebSocketApi`):** Handles `$connect`, `$disconnect`, and `$default` (`subscribe`, `unsubscribe`, `ping`) via `WebSocketFunction`.
- **Connection & Room Store:** Reuses the single DynamoDB table `BlanketRun` with zero table scans (`CONNECTION#<id> / METADATA` and `ROOM#<room> / CONNECTION#<id>`, both with TTL).
- **Event Publishing (`realtime.emit(...)`):** Queries room memberships, re-checks connection eligibility, filters exact volunteer GPS coordinates for non-dispatchers, and delivers envelopes via `ApiGatewayManagementApiClient` (`PostToConnectionCommand`), automatically removing stale connections on `410 Gone`.
- **Async Pipeline:** DynamoDB Streams (`NEW_AND_OLD_IMAGES`) → `StreamProcessorFunction` → EventBridge (`DomainEventBus`, source `blanket-run.domain`) → `EventProcessorFunction` → idempotent `HeatmapProcessor` and `NotificationProcessor`. Both Lambdas have SQS DLQs and bounded retries.

## 2. WebSocket Connection Lifecycle & Authentication

1. **`$connect`:**
   - Extracts a Cognito JWT from the `Authorization: Bearer <token>` header or `?token=<jwt>` query string (never logs the token).
   - Verifies signature, `iss`, `alg`, `exp`, `token_use`, `aud`/`client_id`, `sub`, and role claims via the existing `CognitoTokenVerifier`.
   - Computes `authorizedRooms` exclusively from verified token claims and server-side membership context — client-supplied user/role/centre/shelter/volunteer IDs are never trusted.
   - Atomically persists `CONNECTION#<connectionId> / METADATA` and initial `ROOM#<room> / CONNECTION#<connectionId>` records with a 2-hour TTL.
2. **`$default` actions:**
   - `{"action":"subscribe","room":"centre:C101"}` — re-authorizes server-side before adding membership.
   - `{"action":"unsubscribe","room":"centre:C101"}` — idempotently removes membership.
   - `{"action":"ping"}` — returns `{"ok":true,"event":"pong"}`.
3. **`$disconnect`:**
   - Idempotently deletes `CONNECTION#<connectionId> / METADATA` and every known `ROOM#<room> / CONNECTION#<connectionId>` entry (safe on repeated disconnects or missing records).

## 3. Room Authorization Rules

Valid room formats (strictly validated with Zod):

| Room | Who Can Join / Receive |
| --- | --- |
| `admins` | `ADMIN` only |
| `centre:<centreId>` | `ADMIN`, or `CENTRE_OPERATOR` with matching `centerId` / server-side membership |
| `shelter:<shelterId>` | `ADMIN`, or `SHELTER_OPERATOR` with matching `shelterId` / server-side ownership |
| `volunteer:<volunteerId>` | `ADMIN`, or `VOLUNTEER` where `userId === volunteerId` |

Cross-centre, cross-shelter, cross-volunteer, and arbitrary/forged room names are rejected server-side.

## 4. `realtime.emit(...)`, Event Envelope & Versioning

```ts
await realtime.emit({
  room: 'centre:C101',
  event: 'donation.updated',
  data: { donationId: 'D1', status: 'VERIFIED' },
});
```

Every delivered message uses a versioned envelope (`EVENT_ENVELOPE_VERSION = 1`):

```json
{
  "eventId": "uuid-or-stable-stream-event-id",
  "event": "donation.updated",
  "timestamp": "2026-12-19T00:00:00.000Z",
  "version": 1,
  "data": {}
}
```

- **Versioning convention:** Breaking payload changes increment `version` (integer >= 1). Additive optional fields remain on the current version.
- **Error isolation:** Each recipient delivery is wrapped independently so one failing connection does not block delivery to other valid connections.
- **Stale cleanup:** HTTP `410 Gone` (`GoneException`) deletes the connection record and its room memberships.

## 5. Volunteer Location Privacy

- Exact GPS coordinates (`latitude`, `longitude`, `lat`, `lng`, `lon`, `coordinates`, `exactLocation`, `volunteerLocation`) are **never** delivered to non-dispatcher recipients (`CENTRE_OPERATOR`, `SHELTER_OPERATOR`, or other `VOLUNTEER`s).
- `filterEventDataForRecipient(...)` strips exact coordinate fields and replaces numeric `latitude`/`longitude` pairs with a coarse precision-5 geohash (`approximateCell`, ~4.9 km cell) for non-dispatchers.
- Dispatchers (`isDispatcher === true`, currently `ADMIN`) receive the full payload when authorized for the room.
- `logger.ts` also redacts coordinate and JWT keys (`latitude`, `longitude`, `lat`, `lng`, `lon`, `coordinates`, `exactlocation`, `jwttoken`).

## 6. DynamoDB Record Design

| Item | PK | SK | Purpose |
| --- | --- | --- | --- |
| Connection | `CONNECTION#<connectionId>` | `METADATA` | Auth identity, `authorizedRooms`, `isDispatcher`, `expiresAt`, `ttl` |
| Room membership | `ROOM#<room>` | `CONNECTION#<connectionId>` | O(room size) query fan-out for `realtime.emit` (no `Scan`) |
| Idempotency guard | `IDEMPOTENCY#EVENT#<eventId>` | `CONSUMER#<consumerName>` | Conditional-write deduplication (`7d` TTL) |
| Heatmap cell | `HEATMAP#CELL#<geohash>` | `SUMMARY` | Aggregated cell counts (`eventCount`, `lastEventType`) |
| Notification | `NOTIFICATION#<userId>` | `EVENT#<isoTimestamp>#<eventId>` | Durable user notification (`30d` TTL) |

## 7. DynamoDB Streams + EventBridge Flow & Loop Prevention

- Designed for **at-least-once delivery with idempotent consumers** (never claims exactly-once).
- `StreamProcessorFunction` ignores internal/derived prefixes (`CONNECTION#`, `ROOM#`, `IDEMPOTENCY#`, `HEATMAP#`, `NOTIFICATION#`, and `EVENT#`/`STOCK_SOURCE#`/`IDEMPOTENCY#` sort keys) so consumer writes **never** trigger infinite stream loops.
- Maps domain entity changes (`DONATION#`, `CENTER#/STOCK#`, `BUNDLE#`, `SHELTER#/REQUEST#`, `RESERVATION#`, `DELIVERY#`, `VOLUNTEER#/PROFILE`) to versioned `blanket-run.domain` events and publishes in batches of 10 via `PutEventsCommand`.
- Failed stream records are reported via `batchItemFailures` (`ReportBatchItemFailures`), retried up to 3 times with `BisectBatchOnFunctionError`, and sent to `StreamProcessorDLQ`.
- `EventProcessorFunction` claims each `(eventId, consumer)` pair atomically via `attribute_not_exists(PK)` before running:
  - `HeatmapProcessor` (`heatmap-refresh`): updates `HEATMAP#CELL#<geohash> / SUMMARY`.
  - `NotificationProcessor` (`notification-dispatch`): writes `NOTIFICATION#<userId>` and emits sanitized realtime events to `targetRooms`.
- EventBridge rule retries up to 3 times (max age 1 hour) and routes persistent failures to `EventProcessorDLQ`.

## 8. Environment Variables

| Variable | Used By | Purpose |
| --- | --- | --- |
| `WEBSOCKET_MANAGEMENT_ENDPOINT` | `WebSocketFunction`, `EventProcessorFunction` | `https://<api-id>.execute-api.<region>.amazonaws.com/<stage>` |
| `EVENT_BUS_NAME` | `StreamProcessorFunction` | Custom EventBridge bus name (`DomainEventBus`) |
| `DYNAMODB_TABLE` | All Lambdas | `BlanketRun` |
| `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | All Lambdas (`env.ts` prod validation) | Cognito JWT verification |
| `FRONTEND_ORIGIN` | All Lambdas (`env.ts` prod validation) | Allowed origin(s) |

## 9. Local Testing & Later Deployment

Run unit/integration tests locally (all AWS SDK calls mocked; no live AWS required):

```bash
npm --prefix backend test
npm --prefix backend run typecheck
npm --prefix backend run build
sam validate --lint --template-file infrastructure/template.yaml
sam build --template-file infrastructure/template.yaml
```

**Manual deployment (later, after approval):**

```bash
sam deploy \
  --profile blanket-run \
  --stack-name blanket-run-phase0-dev \
  --region ap-south-1 \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides FrontendOrigin=http://localhost:5173 \
  --no-execute-changeset \
  --resolve-s3
```

Inspect the change set to confirm `Table` (`BlanketRun`) shows `Replacement: False` (enabling DynamoDB Streams is in-place). Live verification items that cannot be validated locally include real API Gateway WebSocket `$connect`/`$disconnect` routing, real `PostToConnection` delivery/`410 Gone` responses, DynamoDB Streams shard delivery, EventBridge rule routing, and SQS DLQ capture.
