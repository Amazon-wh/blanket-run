# Blanket Run — Backend Architecture (Phase 0 & Phase 1)

## 1. Execution Model (Local & AWS Lambda Parity)

The backend is a **stateless modular monolith** written in TypeScript + Express:

- `backend/src/app.ts` builds and exports the Express application (`createApp()` and `app`).
- `backend/src/server.ts` starts an HTTP listener for local development.
- `backend/src/lambda.ts` wraps the exact same `app` with `serverless-http` and exports `handler` for AWS API Gateway HTTP API (`ANY /api/v1/{proxy+}`).

No in-memory sessions, local file uploads, or process-local mutable state are used across requests.

## 2. Layered Module Architecture

```text
Routes (validation, authenticate, authorize)
  ↓
Controllers (HTTP request/response translation only)
  ↓
Services (domain rules, state machines, ownership, invariants)
  ↓
Repositories (DynamoDB single-table queries, conditional updates, transactions)
  ↓
DynamoRepository / AWS SDK v3
```

Implemented modules under `backend/src/modules/`:
- `auth` — `GET /api/v1/auth/me`
- `donations` — `POST /donations`, `GET /donations/my`, `GET /donations/:id`, `POST /donations/:id/verify`, `PATCH /donations/:id/status`
- `inventory` — `GET /centres`, `GET /centres/:id/inventory`, `POST /centres/:id/stock`
- `shelters` — `POST /shelters`, `GET /shelters/:id`, `POST /shelters/:id/requests`, `GET /requests/open`, `PATCH /requests/:id`, `POST /requests/:id/cancel`
- `volunteers` — `GET /volunteers/me`, `PUT /volunteers/profile`, `PATCH /volunteers/status`, `GET /volunteers/:id`

Cross-module boundaries are strictly enforced at the service layer (e.g., `DonationsService` delegates atomic stock-addition transaction item preparation to `InventoryService` rather than touching `InventoryRepository`).

## 3. DynamoDB Single-Table Access Patterns (`BlanketRun`)

| Entity | PK | SK | GSIs |
| :--- | :--- | :--- | :--- |
| Donation | `DONATION#<id>` | `META` | `GSI1PK=DONOR#<donorId>`, `GSI1SK=DONATION#<createdAt>#<id>` |
| Donation Event | `DONATION#<id>` | `EVENT#<ts>#<eventId>` | — |
| Centre Profile | `CENTER#<id>` | `PROFILE` | `GSI1PK=CENTER#ACTIVE`, `GSI2PK=GEO#<geohash>` |
| Centre Stock | `CENTER#<id>` | `STOCK#<itemType>` | — |
| Stock Movement | `CENTER#<id>` | `MOVEMENT#<ts>#<movementId>` | — |
| Stock Source Guard | `CENTER#<id>` | `STOCK_SOURCE#<type>#<sourceId>#<itemType>` | — |
| Shelter Profile | `SHELTER#<id>` | `PROFILE` | `GSI2PK=GEO#<geohash>`, `GSI2SK=SHELTER#<id>` |
| Shelter Request | `SHELTER#<id>` | `REQUEST#<requestId>` | `GSI1PK=REQUEST#OPEN`, `GSI1SK=<URGENCY>#<createdAt>#<requestId>` |
| Request Lookup | `REQUEST#<requestId>` | `META` | — |
| Volunteer Profile | `VOLUNTEER#<id>` | `PROFILE` | `GSI2PK=GEO#<geohash>`, `GSI3PK=VOLUNTEER#AVAILABLE`, `GSI3SK=<geohash>#<id>` |

### Inventory Accounting Invariant

Every centre stock aggregate preserves:

```text
totalReceived = available + reserved + pickedUp + delivered
```

Stock increments execute inside DynamoDB `TransactWriteItems` alongside a conditional `STOCK_SOURCE#...` guard (`attribute_not_exists(PK)`) and an audit `STOCK_MOVEMENT` record so duplicate or concurrent operations cannot double-count stock.
