# Aashray

> **A smart winter-relief logistics and resource orchestration
> platform** that connects donors, collection centres, volunteers, and
> shelters to move blankets and jackets where they are needed most.

Aashray is designed to solve a coordination problem: donated goods
may exist, shelters may urgently need them, and volunteers may be
available, but without a shared operational system, supplies can be
misplaced, duplicated, delayed, or sent to places that do not need them.

The platform brings donation intake, inventory visibility, shelter
requests, volunteer dispatch, delivery tracking, and administrator
oversight into one application.

**Live app:** [Open Aashray](https://blanket-run-7d20vp.amplify.app)

**Demo video:** [Watch the Aashray demo](https://youtu.be/I_Y-TFouXuU?si=Z175dkau4dY82SDc)

## Table of contents

-   [Problem](#problem)
-   [Solution](#solution)
-   [Core capabilities](#core-capabilities)
-   [User roles](#user-roles)
-   [System architecture](#system-architecture)
-   [Technology stack](#technology-stack)
-   [Repository structure](#repository-structure)
-   [Getting started](#getting-started)
-   [Configuration](#configuration)
-   [Main workflows](#main-workflows)
-   [DynamoDB data model](#dynamodb-data-model)
-   [API overview](#api-overview)
-   [Real-time events](#real-time-events)
-   [Security and privacy](#security-and-privacy)
-   [Testing](#testing)
-   [Deployment](#deployment)
-   [Phase 0 AWS infrastructure](docs/PHASE0_INFRASTRUCTURE.md)
-   [Roadmap](#roadmap)
-   [Contributing](#contributing)
-   [License](#license)

## Problem

Winter-relief operations involve multiple independent participants:

1.  Donors have blankets, jackets, and other accepted goods.
2.  Collection centres receive, verify, store, and distribute those
    goods.
3.  Shelters submit requests as their needs change.
4.  Volunteers collect and deliver supplies.
5.  Administrators coordinate the overall operation.

Without a common source of truth, common failure modes include
inaccurate stock counts, duplicate volunteer claims, unfulfilled shelter
requests, unnecessary transfers, and limited visibility into delivery
progress.

## Solution

Aashray provides a shared logistics workflow:

**Donate → Verify → Inventory → Match → Reserve → Pick up → Deliver →
Confirm**

Its central feature is a map-based operations dashboard backed by an
orchestration layer. The system can recommend suitable stock and
volunteers, while authorized administrators retain the ability to
review, approve, and override recommendations.

## Core capabilities

### 1. Donation intake

-   Register a donation and its item types, quantities, and condition.
-   Attach item photographs through secure object-storage uploads.
-   Record a requested pickup or drop-off method.
-   Track the donation through collection and verification.
-   Add accepted quantities to a collection centre's inventory.

### 2. Collection-centre inventory

-   Track stock by centre and item type.
-   Separate available, reserved, picked-up, and delivered quantities.
-   Create traceable bundles with unique identifiers and QR codes.
-   Record stock movements and adjustment reasons.
-   Prevent overselling through conditional writes and DynamoDB
    transactions.

### 3. Shelter requests

-   Register shelters and their service locations.
-   Submit requests for specific item types and quantities.
-   Set urgency and update requirements as circumstances change.
-   Track allocated, fulfilled, and outstanding quantities.
-   Confirm received quantities at delivery.

### 4. Volunteer dispatch

-   Maintain volunteer availability, location, vehicle type, and
    carrying capacity.
-   Show suitable tasks to eligible volunteers.
-   Reserve inventory before confirming a claim.
-   Assign pickup and delivery tasks.
-   Support reassignment when a request or volunteer status changes.

### 5. Admin logistics map

-   Display collection centres, shelters, volunteers, and active
    deliveries.
-   Filter map layers by entity type, status, item type, or urgency.
-   Inspect stock and request details from map markers.
-   Review suggested allocations and approve or override them.
-   Highlight shortages and potential surplus areas.

### 6. Matching and route recommendations

The matching engine can rank candidate allocations using delivery
feasibility, urgency, available stock, and volunteer suitability. Route
services can estimate travel distance and time and propose a practical
stop sequence.

Recommendations are decision support, not automatic guarantees.
Administrators should be able to review exceptional or high-impact
decisions.

### 7. QR-based traceability

-   Generate a unique identifier for each bundle.
-   Scan at pickup to record custody transfer.
-   Confirm delivered quantities at the shelter.
-   Maintain an auditable timeline of bundle events.

### 8. Real-time updates

Socket-based events can notify authorized dashboards when inventory,
requests, assignments, or delivery statuses change. DynamoDB remains the
source of truth; clients should refresh from the API after reconnecting
or detecting a missed update.

### 9. Demand intelligence (planned/optional)

A later version may estimate shelter demand using inventory levels,
consumption history, people served, and weather context. Begin with
transparent rules and only claim predictive accuracy after evaluating a
model against real historical data.

## User roles

  -----------------------------------------------------------------------
  Role                                Main responsibilities
  ----------------------------------- -----------------------------------
  Donor                               Submit donations, schedule
                                      collection, track donation status

  Collection-centre operator          Verify goods, manage inventory,
                                      create bundles

  Shelter operator                    Submit and update requests, confirm
                                      receipt

  Volunteer                           View eligible tasks, claim
                                      assignments, confirm pickup and
                                      delivery

  Administrator                       Manage operations, review
                                      recommendations, intervene and
                                      monitor impact
  -----------------------------------------------------------------------

Use role-based access control on the backend. Hiding a button in the
frontend is not authorization.

## System architecture

``` text
React + TypeScript + Tailwind
        │
        ├── Amplify Hosting
        ├── HTTPS ── API Gateway HTTP API ── Node.js/TypeScript Lambda
        │                                      Express modular monolith
        └── WebSocket ── API Gateway WebSocket API ── Lambda
                                                   │
             Cognito JWT authorizer ───────────────┤
                                                   ├── DynamoDB single table
                                                   ├── Private S3 uploads
                                                   └── Amazon Location Routes

Later-phase async work: DynamoDB Streams/EventBridge, SQS/DLQs, and
EventBridge Scheduler + Lambda for reservation expiry.
```

Phase 0 provides public health, Cognito-protected `/auth/me`, and
authenticated DynamoDB readiness through the Express-on-Lambda API.
Product workflow routes are still planned, and the WebSocket Lambda
remains a placeholder. See the
[Phase 0 AWS infrastructure guide](docs/PHASE0_INFRASTRUCTURE.md).

### Architectural principles

-   **Modular monolith first:** one Node.js API with clearly separated
    modules is simpler to build and deploy during a hackathon than many
    microservices.
-   **DynamoDB is the source of truth:** update it before broadcasting
    real-time events.
-   **Transactions for critical state changes:** inventory reservation
    and related records should succeed or fail together.
-   **Asynchronous work for background tasks:** reservation expiry,
    notifications, and analytics can run outside the request path.
-   **Human-in-the-loop operations:** recommendations should be
    reviewable and overridable by authorized administrators.

## Technology stack

  -----------------------------------------------------------------------
  Layer                   Technology              Purpose
  ----------------------- ----------------------- -----------------------
  Frontend                React + TypeScript      Role-based web
                                                  application

  Styling                 Tailwind CSS            Responsive interface

  Maps                    Leaflet + OpenStreetMap Operational map

  Frontend hosting        AWS Amplify Hosting     Static frontend hosting

  REST API                API Gateway HTTP API    Lambda API entry point

  Backend                 Node.js + TypeScript    Express modular
                                                  monolith (target)

  Database                Amazon DynamoDB         Operational records and
                                                  transactions

  File storage            Amazon S3               Donation images and
                                                  delivery evidence

  Authentication          Amazon Cognito          Identity and JWT claims

  Real-time               API Gateway WebSocket   Live dashboard updates
                          API + Lambda             (planned)

  Routing                 Amazon Location         Route and matrix estimates
                          Service

  Notifications           Amazon SNS              Optional alerts

  Scheduled jobs          EventBridge Scheduler   Reservation expiry
                          + Lambda                (later phase)

  Infrastructure          AWS SAM                 Stack definition and build

  Optional ML             Amazon SageMaker AI     Demand prediction only if
                                                  historical data permits
  -----------------------------------------------------------------------

Choose one authentication approach and one notification provider for the
initial release; the alternatives above are options, not a requirement
to integrate all of them.

## Repository structure

A suggested monorepo layout:

``` text
blanket-run/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   │   ├── Admin/
│   │   │   ├── Donor/
│   │   │   ├── Shelter/
│   │   │   └── Volunteer/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   └── types/
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   ├── donations/
│   │   │   ├── inventory/
│   │   │   ├── shelters/
│   │   │   ├── volunteers/
│   │   │   ├── dispatch/
│   │   │   ├── matching/
│   │   │   └── analytics/
│   │   ├── services/
│   │   ├── app.ts
│   │   └── server.ts
│   └── package.json
├── infrastructure/
│   ├── dynamodb/
│   └── deployment/
├── docs/
│   └── IMPLEMENTATION.md
├── .env.example
└── README.md
```

Adapt this structure to the actual repository as it evolves.

## Getting started

> The commands below match the Phase 0 scripts in this repository.

### Prerequisites

-   Node.js 22 LTS (22.18 or later; 22.24 is the recommended baseline)
    and npm
-   Docker Desktop for Mac, for the local DynamoDB-compatible table
-   An AWS account and an AWS region
-   AWS CLI, AWS SAM CLI, and an approved AWS profile for AWS operations
-   See [Phase 0 AWS infrastructure](docs/PHASE0_INFRASTRUCTURE.md) for
    Node setup, local health check, validation, and deployment commands.

### 1. Clone the repository

``` bash
git clone <YOUR_REPOSITORY_URL>
cd blanket-run
```

### 2. Install dependencies

``` bash
npm ci --prefix backend
npm ci --prefix frontend
```

### 3. Configure environment variables

The Vite frontend reads `.env.local`; the backend reads `.env` using
Node's built-in env-file support:

``` bash
cp frontend/.env.example frontend/.env.local
cp backend/.env.example backend/.env
```

Do not put AWS credentials, Cognito passwords, or tokens in either file.
Use an AWS profile for AWS CLI tools.

### 4. Start local DynamoDB and the backend

Start DynamoDB Local in one terminal:

```bash
docker run --rm --name blanket-run-dynamodb \
  -p 127.0.0.1:8000:8000 amazon/dynamodb-local:latest \
  -jar DynamoDBLocal.jar -sharedDb -inMemory
```

In another terminal, create and check the local table, then start the API:

```bash
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev:db:setup
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev:db:check
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev
```

The local API exposes public `GET /api/v1/health`, protected
`GET /api/v1/auth/me`, and protected `GET /api/v1/health/ready`. Readiness
checks base-table read/write access and queries each GSI without scanning.
Other product API routes remain unimplemented.

### 5. Start the frontend

In another terminal:

``` bash
cd frontend
npm run dev
```

Open the local URL printed by the frontend development server.

## Configuration

Backend environment variables (the example config points to DynamoDB Local):

``` dotenv
PORT=4000
AWS_REGION=ap-south-1
DYNAMODB_TABLE=BlanketRun
DYNAMODB_ENDPOINT=http://localhost:8000
UPLOAD_BUCKET=
COGNITO_USER_POOL_ID=
COGNITO_CLIENT_ID=
FRONTEND_ORIGIN=http://localhost:5173
```

Example frontend variable:

``` dotenv
VITE_API_BASE_URL=http://localhost:4000/api/v1
VITE_WS_URL=
VITE_COGNITO_USER_POOL_ID=
VITE_COGNITO_CLIENT_ID=
```

The frontend health status calls the local API by default. Cognito sign-in
requires the deployed User Pool outputs; UI-only demo role switching is
not authentication. For Lambda, omit `DYNAMODB_ENDPOINT`; the SDK uses
the function's AWS region and least-privilege execution role. See
[Phase 0 AWS infrastructure](docs/PHASE0_INFRASTRUCTURE.md) for SAM
validation, deployment, and post-deployment checks. Set `VITE_WS_URL` to the
SAM `WebSocketUrl` output to enable authenticated live updates in non-demo
sessions. On reconnect, active pages reload their authoritative REST data.

## Main workflows

### Donation to inventory

1.  Donor creates a donation.
2.  Backend creates a donation record with `CREATED` status.
3.  Collection is scheduled or donor drops off the goods.
4.  Collection-centre operator verifies item type, quantity, and
    condition.
5.  Backend records a stock movement and updates the inventory aggregate
    atomically.
6.  A bundle is created and assigned a QR identifier.
7.  Donation status becomes `ADDED_TO_INVENTORY`.

### Shelter request to delivery

1.  Shelter creates a request.
2.  Matching service finds candidate centres with relevant available
    stock.
3.  Matching service finds eligible volunteers based on availability and
    capacity.
4.  Admin reviews the recommendation or the configured policy permits an
    eligible self-claim.
5.  Backend reserves inventory transactionally.
6.  Volunteer confirms pickup; stock moves from `reserved` to
    `pickedUp`.
7.  Volunteer delivers the bundle.
8.  Shelter confirms the received quantity.
9.  Stock movement and delivery records are finalized.

### Changing requirements

1.  Shelter updates or cancels a request.
2.  Backend recalculates the outstanding quantity.
3.  Unpicked reservations may be released or adjusted transactionally.
4.  Goods already picked up remain in the volunteer's custody record.
5.  Matching service suggests a new destination if reallocation is
    appropriate.
6.  Authorized admin approves the reassignment.
7.  A new assignment and audit event are recorded.

## DynamoDB data model

The recommended starting point is a single-table design with:

-   Partition key: `PK` (String)
-   Sort key: `SK` (String)

Illustrative items:

  ---------------------------------------------------------------------------------------
  Entity                  PK                              SK
  ----------------------- ------------------------------- -------------------------------
  User profile            `USER#<userId>`                 `PROFILE`

  Centre profile          `CENTER#<centerId>`             `PROFILE`

  Centre stock            `CENTER#<centerId>`             `STOCK#<itemType>`

  Donation                `DONATION#<donationId>`         `META`

  Donation event          `DONATION#<donationId>`         `EVENT#<timestamp>#<eventId>`

  Shelter profile         `SHELTER#<shelterId>`           `PROFILE`

  Shelter request         `SHELTER#<shelterId>`           `REQUEST#<requestId>`

  Volunteer profile       `VOLUNTEER#<volunteerId>`       `PROFILE`

  Volunteer task          `VOLUNTEER#<volunteerId>`       `TASK#<taskId>`

  Bundle                  `BUNDLE#<bundleId>`             `META`

  Reservation             `RESERVATION#<reservationId>`   `META`

  Delivery                `DELIVERY#<deliveryId>`         `META`
  ---------------------------------------------------------------------------------------

Suggested secondary-index access patterns:

  Index   Partition key   Sort key   Access pattern
  ------- --------------- ---------- -----------------------------------------
  GSI1    `GSI1PK`        `GSI1SK`   Requests by status/priority
  GSI2    `GSI2PK`        `GSI2SK`   Geohash-cell lookup for nearby entities
  GSI3    `GSI3PK`        `GSI3SK`   Volunteers by availability/location

Index key attributes must be added to each item that should participate
in that index. Geohash lookup requires querying the cells intersecting a
radius; a single prefix is not sufficient for every boundary case.

### Inventory invariant

Maintain the following quantities for each centre and item type:

-   `available`
-   `reserved`
-   `pickedUp`
-   `delivered`

The intended invariant is:

``` text
totalReceived = available + reserved + pickedUp + delivered
```

Every stock transition must update the aggregate and write an auditable
movement/event. Define explicit handling for rejected, damaged,
returned, or adjusted goods rather than silently changing totals.

## API overview

Base path: `/api/v1`

  -----------------------------------------------------------------------
  Area                                Example endpoints
  ----------------------------------- -----------------------------------
  Authentication                      `POST /auth/register`,
                                      `POST /auth/login`, `GET /auth/me`

  Donations                           `POST /donations`,
                                      `GET /donations/my`,
                                      `POST /donations/upload-url`,
                                      `POST /donations/:id/verify`

  Centres                             `GET /centres`,
                                      `GET /centres/nearby`,
                                      `GET /centres/:id/inventory`

  Shelters                            `POST /shelters/:id/requests`,
                                      `GET /requests/open`,
                                      `PATCH /requests/:id`

  Volunteers                          `GET /volunteers/nearby`,
                                      `PATCH /volunteers/status`,
                                      `GET /volunteers/tasks`

  Reservations                        `POST /reservations`,
                                      `POST /reservations/:id/confirm`,
                                      `POST /reservations/:id/cancel`

  Deliveries                          `POST /deliveries/:id/pickup`,
                                      `POST /deliveries/:id/complete`

  Matching                            `POST /matching/recommend`,
                                      `POST /dispatch/assign`,
                                      `POST /dispatch/reassign`

  Admin                               `GET /admin/map-data`,
                                      `GET /admin/analytics`,
                                      `POST /admin/emergency`

  Routes                              `POST /routes/optimize`
  -----------------------------------------------------------------------

The exact request/response schemas and authorization rules should be
maintained alongside the backend code or in an OpenAPI specification.

## Real-time events

Suggested API Gateway WebSocket event names:

-   `inventory.updated`
-   `request.created`
-   `request.updated`
-   `volunteer.location`
-   `delivery.assigned`
-   `delivery.status`
-   `emergency.created`

Authorize connection memberships and subscriptions on the server; do not
trust client-supplied user or room identifiers. Do not broadcast precise
volunteer or beneficiary locations to all users. Emit events only after
the corresponding database operation succeeds. Clients should re-fetch
authoritative state after reconnecting. The Phase 0 WebSocket handler
remains a placeholder that rejects connections.

## Security and privacy

-   Enforce authorization in backend middleware and service methods.
-   Use IAM roles and least-privilege policies for AWS access.
-   Keep AWS credentials out of frontend bundles and Git.
-   Use short-lived S3 pre-signed URLs and private buckets.
-   Validate uploaded file type, size, and ownership.
-   Validate all quantities, statuses, coordinates, and user-supplied
    identifiers.
-   Use idempotency keys for operations that may be retried.
-   Restrict access to shelter and volunteer location data.
-   Avoid publishing beneficiary names or personal details on the map.
-   Log administrative overrides and inventory adjustments.
-   Apply rate limits to authentication, upload URL, and claim
    endpoints.

## Testing

Prioritize tests for correctness under concurrent and changing
conditions:

-   Two volunteers claim the same stock simultaneously.
-   A claim exceeds available quantity.
-   A reservation expires and releases stock exactly once.
-   A pickup races with reservation expiry.
-   A shelter reduces or cancels its request.
-   A volunteer becomes unavailable after assignment.
-   A QR code is scanned twice.
-   A delivery is confirmed with a quantity different from the bundle
    quantity.
-   A user attempts an operation outside their role.
-   A client reconnects after missing real-time events.

For critical reservation flows, use DynamoDB transactions and
conditional expressions. TTL deletion is asynchronous and must not be
relied upon as the reservation-expiry mechanism. A scheduled worker
should check expiry and conditionally release inventory. Make release
operations idempotent.

## Deployment

A practical target deployment:

  Component        Suggested service
  ---------------- -----------------------------
  React frontend   AWS Amplify Hosting
  REST API         API Gateway HTTP API + Lambda
  WebSocket        API Gateway WebSocket API + Lambda
  Database         DynamoDB single table
  File storage     Private S3 bucket
  Authentication   Amazon Cognito JWT authorizer
  Infrastructure   AWS SAM

The exact development deployment and resource-verification commands are
in the [Phase 0 AWS infrastructure guide](docs/PHASE0_INFRASTRUCTURE.md).
The guide describes resources only; deploying them is an explicit
operator action.

## Roadmap

### MVP

-   Role-based login
-   Donation submission and verification
-   Shelter requests
-   Collection-centre inventory
-   Volunteer task assignment
-   Transaction-safe inventory reservation
-   Admin map with core markers
-   Pickup and delivery confirmation

### Next

-   QR bundle tracking
-   Live inventory and delivery updates
-   Geospatial centre lookup
-   Matching recommendations
-   Route optimization
-   Admin reassignment and emergency priority
-   Impact analytics

### Future

-   Demand forecasting based on validated historical data
-   Offline volunteer workflows with conflict-aware synchronization
-   Multi-centre allocation optimization
-   Cross-region surplus redistribution
-   Multilingual interface
-   More advanced notification and reporting workflows

## Contributing

Contributions are welcome.

1.  Create a feature branch.
2.  Keep business logic in the relevant backend module.
3.  Add tests for inventory and authorization changes.
4.  Update API documentation when contracts change.
5.  Open a pull request with a concise description and test evidence.

## License

Choose and add a license before publishing or accepting external
contributions. Until a license is added, do not assume the repository is
open source or that others have permission to reuse its code.
