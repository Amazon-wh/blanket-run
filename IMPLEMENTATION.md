# Blanket Run --- Implementation Guide

This document describes a practical implementation plan for Blanket Run
using **React, Node.js, Express, and Amazon DynamoDB**. It covers the
system boundaries, DynamoDB access patterns, transactional inventory
logic, API contracts, frontend modules, matching and routing, real-time
updates, testing, deployment, and hackathon execution.

> **Status note:** This is an implementation blueprint. Names,
> endpoints, key patterns, and examples are proposed conventions. Update
> them to match the actual code and AWS resources created in the
> repository.

## 1. Product scope and engineering goals

### Primary objective

Coordinate the movement of donated blankets and jackets from donors and
collection centres to shelters through verified inventory, volunteer
dispatch, and delivery confirmation.

### Non-negotiable correctness goals

1.  A unit of stock must never be allocated twice.
2.  Every stock transition must be traceable.
3.  A reservation must expire safely and release stock at most once.
4.  A shelter requirement change must not make already-picked-up goods
    appear available at the centre.
5.  Only authorized users may perform operational actions.
6.  Real-time messages must reflect committed database state, not
    replace it.

### Initial scope

Build one React application with role-specific views and one modular
Express API. Use DynamoDB as the operational database and S3 for files.
Add matching, routing, and demand intelligence incrementally.

## 2. High-level architecture

``` text
React + TypeScript + Tailwind
  ├── Donor portal
  ├── Collection-centre portal
  ├── Shelter portal
  ├── Volunteer portal
  └── Admin command map
          │
    AWS Amplify Hosting
          │
    ┌─────┴───────────────┐
    │                     │
API Gateway HTTP API   API Gateway WebSocket API
    │                     │
Node.js / TypeScript Lambda functions
    │
    ├── Express modular monolith (target REST API)
    ├── Cognito JWT authorizer and role groups
    ├── DynamoDB single table
    ├── Private S3 uploads
    └── Amazon Location Service Routes

Later phases: DynamoDB Streams/EventBridge, SQS with DLQs, and
EventBridge Scheduler + Lambda for reservation expiry.
```

Phase 0 now provides a public health route, Cognito-verified `/auth/me`,
an authenticated DynamoDB readiness probe, local DynamoDB table setup,
and Cognito SRP sign-in in the frontend. Product workflow APIs and
authenticated WebSocket/realtime features remain unimplemented. See
[Track D Phase 0 infrastructure](./docs/PHASE0_INFRASTRUCTURE.md) for
the current resources, local checks, deployment guide, and limitations.

### Backend module boundaries

  Module           Owns
  ---------------- -------------------------------------------------
  `auth`           Identity verification, roles, permissions
  `donations`      Donation lifecycle and verification
  `inventory`      Stock aggregates and stock movements
  `shelters`       Shelter profiles and supply requests
  `volunteers`     Volunteer profile, availability, capacity
  `bundles`        Bundle creation, QR identifiers, custody events
  `reservations`   Temporary stock holds and expiry
  `dispatch`       Task assignment and reassignment
  `matching`       Candidate generation and scoring
  `routes`         Route estimates and stop ordering
  `analytics`      Operational metrics and reporting
  `realtime`       Authorized API Gateway WebSocket connections and events

Keep modules in one deployable application initially. Modules should
call service functions, not import each other's database internals.

## 3. Repository layout

``` text
blanket-run/
├── frontend/
│   └── src/
│       ├── app/
│       ├── components/
│       ├── features/
│       │   ├── admin/
│       │   ├── donor/
│       │   ├── centre/
│       │   ├── shelter/
│       │   ├── volunteer/
│       │   ├── map/
│       │   └── deliveries/
│       ├── hooks/
│       ├── lib/
│       ├── services/
│       └── types/
├── backend/
│   └── src/
│       ├── config/
│       ├── middleware/
│       ├── modules/
│       ├── services/
│       ├── jobs/
│       ├── utils/
│       ├── app.ts
│       └── server.ts
├── infrastructure/
│   ├── dynamodb/
│   ├── iam/
│   └── deployment/
├── docs/
│   ├── README.md
│   └── IMPLEMENTATION.md
└── .env.example
```

## 4. DynamoDB design

### 4.1 Table definition

Start with a single table named `BlanketRun`:

  Attribute   Type     Role
  ----------- -------- ---------------
  `PK`        String   Partition key
  `SK`        String   Sort key

Create secondary indexes based on real query requirements. The following
are suggested access patterns, not a universal schema.

### 4.2 Entity key patterns

  Entity            PK                   SK
  ----------------- -------------------- -----------------------------------
  User              `USER#<id>`          `PROFILE`
  Centre            `CENTER#<id>`        `PROFILE`
  Centre stock      `CENTER#<id>`        `STOCK#<type>`
  Donation          `DONATION#<id>`      `META`
  Donation event    `DONATION#<id>`      `EVENT#<ISO timestamp>#<eventId>`
  Shelter           `SHELTER#<id>`       `PROFILE`
  Shelter request   `SHELTER#<id>`       `REQUEST#<id>`
  Volunteer         `VOLUNTEER#<id>`     `PROFILE`
  Volunteer task    `VOLUNTEER#<id>`     `TASK#<id>`
  Bundle            `BUNDLE#<id>`        `META`
  Reservation       `RESERVATION#<id>`   `META`
  Delivery          `DELIVERY#<id>`      `META`

Use UUIDs or similarly collision-resistant identifiers. Avoid putting
personally identifying information in keys.

### 4.3 Suggested GSIs

  Index   Partition key   Sort key   Intended query
  ------- --------------- ---------- ----------------------------------
  GSI1    `GSI1PK`        `GSI1SK`   Open requests by urgency/time
  GSI2    `GSI2PK`        `GSI2SK`   Location-cell lookup
  GSI3    `GSI3PK`        `GSI3SK`   Available volunteers by location

Example attributes:

``` json
{
  "PK": "SHELTER#S101",
  "SK": "REQUEST#R501",
  "GSI1PK": "REQUEST#OPEN",
  "GSI1SK": "CRITICAL#2026-12-17T10:00:00Z#R501"
}
```

``` json
{
  "PK": "CENTER#C101",
  "SK": "PROFILE",
  "GSI2PK": "GEO#tdr1",
  "GSI2SK": "CENTER#C101",
  "latitude": 25.5941,
  "longitude": 85.1376
}
```

``` json
{
  "PK": "VOLUNTEER#V101",
  "SK": "PROFILE",
  "GSI3PK": "VOLUNTEER#AVAILABLE",
  "GSI3SK": "tdr1#V101"
}
```

Only add GSI attributes to items that should appear in the relevant
index. GSI queries are eventually consistent; use them to discover
candidates, then validate critical state against base-table items.

### 4.4 Geospatial lookup

DynamoDB does not provide native radius queries. Use geohash cells:

1.  Convert a latitude/longitude to a geohash.
2.  Determine all geohash cells intersecting the search radius.
3.  Query GSI2 for each relevant cell.
4.  Combine and deduplicate results.
5.  Calculate actual great-circle distance (for example, Haversine).
6.  Filter candidates to the requested radius.
7.  Rank by route time or distance where appropriate.

Do not query only one geohash prefix; a radius may cross cell
boundaries. For larger-scale geographic searches, consider a dedicated
geospatial index/service.

### 4.5 Inventory item

Example:

``` json
{
  "PK": "CENTER#C101",
  "SK": "STOCK#BLANKET",
  "totalReceived": 100,
  "available": 60,
  "reserved": 20,
  "pickedUp": 10,
  "delivered": 10,
  "updatedAt": "2026-12-17T10:00:00.000Z"
}
```

Maintain:

``` text
totalReceived = available + reserved + pickedUp + delivered
```

This is a simplified accounting model. If goods can be rejected,
damaged, returned, or transferred, represent those movements explicitly
and define how they affect the aggregate.

### 4.6 Reservation item

``` json
{
  "PK": "RESERVATION#RES-123",
  "SK": "META",
  "centerId": "C101",
  "volunteerId": "V101",
  "bundleId": "B101",
  "quantity": 15,
  "status": "ACTIVE",
  "createdAt": "2026-12-17T10:00:00.000Z",
  "expiresAt": "2026-12-17T10:10:00.000Z",
  "ttl": 1797502200
}
```

Store expiry as an ISO timestamp and index both ACTIVE and CONFIRMED reservations until pickup. EventBridge Scheduler runs the expiry worker every minute. Reservation records are retained as transaction history.

## 5. State machines

Use explicit states and validate every transition on the backend.

### 5.1 Donation lifecycle

``` text
CREATED
  ├──> PICKUP_SCHEDULED
  │       └──> COLLECTED
  └──> DROPPED_OFF
          │
          ▼
       VERIFIED
          │
          ├──> REJECTED
          └──> ADDED_TO_INVENTORY
```

### 5.2 Reservation lifecycle

``` text
ACTIVE
  ├──> CONFIRMED
  │       └──> PICKED_UP
  │                └──> COMPLETED
  ├──> CANCELLED
  └──> EXPIRED
```

`CONFIRMED` means the volunteer accepted the task. Both ACTIVE and CONFIRMED reservations can expire or be cancelled before physical pickup.

### 5.3 Request lifecycle

``` text
OPEN
  └──> PARTIALLY_ALLOCATED
          └──> FULLY_ALLOCATED
                   └──> IN_PROGRESS
                            └──> FULFILLED

OPEN / PARTIALLY_ALLOCATED
  └──> CANCELLED
```

A request may also be `ON_HOLD` if an administrator needs to
investigate. Keep request status separate from delivery status.

### 5.4 Delivery lifecycle

``` text
ASSIGNED
  └──> PICKUP_PENDING
          └──> IN_TRANSIT
                  ├──> DELIVERED
                  └──> EXCEPTION
```

## 6. Critical inventory transaction design

### 6.1 Reserve stock

A reservation should atomically:

1.  Decrease `available`.
2.  Increase `reserved`.
3.  Create a reservation record.
4.  Optionally update a request allocation and create a task, provided
    each item is written only once in the transaction.

Use `TransactWriteItems` with a condition such as:

``` text
available >= :requestedQuantity
```

Also conditionally ensure that the reservation identifier does not
already exist.

Illustrative AWS SDK v3 pseudocode:

``` javascript
const command = new TransactWriteItemsCommand({
  TransactItems: [
    {
      Update: {
        TableName,
        Key: marshall({
          PK: `CENTER#${centerId}`,
          SK: `STOCK#${itemType}`
        }),
        UpdateExpression:
          "SET available = available - :q, reserved = reserved + :q",
        ConditionExpression: "available >= :q",
        ExpressionAttributeValues: marshall({
          ":q": quantity
        })
      }
    },
    {
      Put: {
        TableName,
        Item: marshall({
          PK: `RESERVATION#${reservationId}`,
          SK: "META",
          centerId,
          volunteerId,
          quantity,
          itemType,
          status: "ACTIVE",
          expiresAt
        }),
        ConditionExpression: "attribute_not_exists(PK)"
      }
    }
  ]
});
```

The example omits request/task writes for clarity. Add them only after
deciding their key layout and ensuring the transaction does not target
the same item twice.

### 6.2 Idempotency

A network timeout can occur after DynamoDB commits but before the client
receives the response. A client retry must not create another
reservation.

Recommended approach:

-   Require an `Idempotency-Key` on reservation creation.
-   Store the key and result against the authenticated actor.
-   Conditionally create the idempotency record.
-   Return the stored result for a repeated request.
-   Keep the idempotency record for a defined retry window.

DynamoDB transaction client tokens can also help with transaction retry
idempotency within their supported window, but an application-level
idempotency design is still useful for API semantics.

### 6.3 Reservation expiry

Use EventBridge Scheduler, EventBridge + Lambda, or a worker that
periodically finds reservations due for expiry.

For each candidate:

1.  Read the reservation.
2.  Verify the reservation is ACTIVE or CONFIRMED and `expiresAt <= now`.
3.  Execute a transaction:
    -   Conditionally change the unpicked reservation to `EXPIRED`.
    -   Decrease `reserved`.
    -   Increase `available`.
4.  If the condition fails, another operation already changed the
    reservation; do nothing.
5.  Record an event/audit entry.

The condition on the reservation makes expiry idempotent. Do not depend
on TTL deletion to perform the stock update.

### 6.4 Pickup transition

At physical pickup:

-   Condition reservation is in the expected state.
-   Decrease centre `reserved`.
-   Increase centre `pickedUp` or move quantity into a volunteer-custody
    record.
-   Update the delivery/bundle custody state.
-   Record who scanned the QR and when.

After pickup, the goods are no longer available at the centre. If the
shelter changes its request, reallocation must account for the
volunteer's carried stock and a new destination/approval. Never add
picked-up stock back to centre availability unless a return is
physically verified.

### 6.5 Delivery transition

At shelter receipt:

-   Verify the delivery belongs to the shelter and volunteer.
-   Record delivered quantity and recipient confirmation.
-   Decrease in-transit/custody quantity.
-   Increase delivered quantity in the appropriate accounting view.
-   Mark the bundle/delivery status.
-   Record the audit event.

For partial deliveries, track delivered and remaining quantities
explicitly.

## 7. API contract plan

Base URL: `/api/v1`

All protected endpoints require a verified identity token. The backend
derives the actor ID and role from verified claims; never trust a role
supplied in the request body.

### Authentication and profiles

  Method    Path              Access
  --------- ----------------- ---------------------------------
  `GET`     `/auth/me`        Authenticated
  `PATCH`   `/auth/profile`   Authenticated
  `POST`    `/users`          Admin/invited onboarding policy

If Cognito handles sign-up and login, use its SDK/hosted UI rather than
implementing password storage yourself.

### Donations

  Method    Path                      Access
  --------- ------------------------- -----------------------------------
  `POST`    `/donations`              Donor
  `GET`     `/donations/my`           Donor
  `GET`     `/donations/:id`          Owner / assigned operator / admin
  `POST`    `/donations/upload-url`   Donor
  `POST`    `/donations/:id/verify`   Centre operator
  `PATCH`   `/donations/:id/status`   Authorized operator

Suggested donation creation body:

``` json
{
  "items": [
    { "itemType": "BLANKET", "quantity": 10, "condition": "GOOD" },
    { "itemType": "JACKET", "quantity": 5, "condition": "NEW" }
  ],
  "fulfilmentMethod": "PICKUP",
  "pickupLocation": {
    "latitude": 25.5941,
    "longitude": 85.1376
  },
  "notes": "Packed in labelled bags"
}
```

### Centres and inventory

  Method   Path                       Access
  -------- -------------------------- -------------------------------
  `GET`    `/centres`                 Authenticated / public policy
  `GET`    `/centres/nearby`          Authorized
  `GET`    `/centres/:id/inventory`   Centre operator / admin
  `POST`   `/centres/:id/stock`       Centre operator
  `GET`    `/centres/:id/bundles`     Centre operator / admin
  `POST`   `/bundles`                 Centre operator

Stock additions should reference a verified donation or a documented
adjustment reason. Avoid an unrestricted endpoint that allows arbitrary
quantity changes.

### Shelters and requests

  Method    Path                       Access
  --------- -------------------------- -----------------------------
  `POST`    `/shelters`                Admin / approved onboarding
  `GET`     `/shelters/:id`            Authorized
  `POST`    `/shelters/:id/requests`   Shelter operator
  `GET`     `/requests/open`           Authorized operations users
  `PATCH`   `/requests/:id`            Owning shelter / admin
  `POST`    `/requests/:id/cancel`     Owning shelter / admin

### Volunteers, reservations, and deliveries

  -----------------------------------------------------------------------------
  Method                  Path                          Access
  ----------------------- ----------------------------- -----------------------
  `GET`                   `/volunteers/nearby`          Dispatcher / admin

  `PATCH`                 `/volunteers/status`          Volunteer

  `GET`                   `/volunteers/tasks`           Volunteer

  `POST`                  `/reservations`               Eligible volunteer /
                                                        dispatcher

  `POST`                  `/reservations/:id/confirm`   Reservation owner

  `POST`                  `/reservations/:id/cancel`    Owner / authorized
                                                        admin

  `POST`                  `/deliveries/:id/pickup`      Assigned volunteer

  `POST`                  `/deliveries/:id/complete`    Assigned volunteer +
                                                        shelter confirmation
                                                        policy
  -----------------------------------------------------------------------------

Reservation request:

``` json
{
  "centerId": "C101",
  "itemType": "BLANKET",
  "quantity": 15,
  "requestId": "R501",
  "bundleId": "B101"
}
```

Require an `Idempotency-Key` header for reservation creation.

### Matching, routing, and admin

  Method   Path                    Access
  -------- ----------------------- --------------------
  `POST`   `/matching/recommend`   Dispatcher / admin
  `POST`   `/dispatch/assign`      Dispatcher / admin
  `POST`   `/dispatch/reassign`    Dispatcher / admin
  `POST`   `/routes/optimize`      Authorized
  `GET`    `/admin/map-data`       Admin
  `GET`    `/admin/analytics`      Admin
  `POST`   `/admin/emergency`      Admin

Use consistent error responses, for example:

``` json
{
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "The requested quantity is no longer available."
  }
}
```

Suggested HTTP status codes:

-   `200` successful read/update
-   `201` created
-   `400` invalid request
-   `401` unauthenticated
-   `403` unauthorized
-   `404` missing resource
-   `409` state conflict or insufficient stock
-   `422` semantically invalid transition
-   `429` rate limited
-   `500` unexpected server error

## 8. Matching engine

### 8.1 Candidate generation

For each open shelter request:

1.  Read the shelter's location and request details.
2.  Query nearby geohash cells for centres.
3.  Fetch centre stock records for the requested item type.
4.  Exclude centres with insufficient available stock, unless split
    allocation is allowed.
5.  Find volunteers in nearby cells.
6.  Exclude volunteers who are unavailable or lack capacity.
7.  Estimate travel distance/time using a routing service.
8.  Rank the remaining candidates.

### 8.2 Scoring

A transparent normalized score can combine:

``` text
score =
    0.35 * deliveryFeasibility
  + 0.30 * urgency
  + 0.20 * stockSuitability
  + 0.15 * volunteerSuitability
```

All terms should be normalized to `[0, 1]`, with higher values meaning
better candidates.

Define each term precisely. For example:

-   `deliveryFeasibility`: inverse normalized route time, subject to a
    maximum practical time.
-   `urgency`: mapped from request priority and time waiting.
-   `stockSuitability`: how well available quantity fulfils the
    requested quantity without creating an unacceptable shortage
    elsewhere.
-   `volunteerSuitability`: availability, capacity, workload, and
    vehicle compatibility.

The weights are initial heuristics, not validated truths. Tune them with
operational feedback and explain the score to administrators.

### 8.3 Split allocation

If no single centre can fulfil the whole request, optionally propose
multiple centres:

-   Centre A contributes 20.
-   Centre B contributes 15.
-   Total allocation is 35.

For a stronger optimizer, formulate allocation as a min-cost flow
problem with constraints for stock, shelter demand, and transport
capacity. For the hackathon MVP, a greedy strategy sorted by urgency and
route cost is easier to implement and explain.

### 8.4 Avoid race conditions

Matching results are suggestions and may become stale. At approval/claim
time, revalidate inventory, request status, volunteer availability, and
capacity inside conditional writes/transactions. Never assume a previous
GSI read still reflects current stock.

## 9. Volunteer assignment and route planning

### Volunteer eligibility

A volunteer is eligible only if:

-   Status is `AVAILABLE`.
-   Vehicle/carrying capacity is sufficient.
-   They are within the configured service radius or willing to travel.
-   They have no conflicting active task under the selected policy.
-   Their account is approved.

### Route optimization

For a single pickup and multiple shelter stops:

1.  Prefer Amazon Location Service for route matrix/duration estimates;
    use the configured routing fallback when it is unavailable.
2.  Start at the pickup centre.
3.  Create a stop sequence using nearest-neighbour as a baseline.
4.  Improve it with 2-opt if time permits.
5.  Respect delivery time windows and capacity if those constraints are
    modeled.
6.  Display the route and estimated times.
7.  Recalculate when a stop is cancelled or a new urgent stop is
    approved.

Do not label straight-line distance as driving distance. If routing is
unavailable, show a clear fallback estimate.

## 10. QR and bundle tracking

A bundle record should contain:

``` json
{
  "PK": "BUNDLE#B101",
  "SK": "META",
  "centerId": "C101",
  "itemType": "BLANKET",
  "quantity": 15,
  "status": "AVAILABLE",
  "qrTokenId": "opaque-random-token-id"
}
```

The QR code should encode an opaque identifier or signed, non-sensitive
token, not private user or shelter details.

Recommended scan flow:

1.  Volunteer authenticates.
2.  Client submits the scanned token to the backend.
3.  Backend resolves the bundle and checks the volunteer's assignment.
4.  Backend validates the current state.
5.  Backend performs the appropriate conditional transaction.
6.  Backend writes an audit event and emits a real-time update.

A repeated scan should return the existing state or a conflict response;
it must not apply the stock movement twice.

## 11. S3 uploads

Use a private S3 bucket.

Upload sequence:

1.  Authenticated client requests an upload URL.
2.  Backend validates allowed content type, file size, and ownership.
3.  Backend generates a unique object key.
4.  Backend returns a short-lived pre-signed PUT URL.
5.  Client uploads directly to S3.
6.  Client tells backend the upload completed.
7.  Backend verifies the object metadata as needed and associates the
    key with the donation.

Do not trust a filename or MIME type supplied by the browser without
validation. Consider malware scanning for a production deployment.

## 12. Real-time updates with API Gateway WebSocket API

The target transport is API Gateway WebSocket API with Lambda routes
(`$connect`, `$disconnect`, `$default`) and
`ApiGatewayManagementApiClient` for server-to-client posts. Suggested
event names:

  Event                  Payload summary
  ---------------------- ------------------------------------------
  `inventory.updated`    Centre, item type, new aggregate version
  `request.created`      Request ID, shelter ID, priority
  `request.updated`      Request ID, changed status/quantity
  `delivery.assigned`    Delivery ID, assigned volunteer
  `delivery.status`      Delivery ID, new status
  `volunteer.location`   Authorized location update
  `emergency.created`    Emergency ID, affected area/priority

### Connection authorization

-   Verify Cognito/JWT identity at `$connect`.
-   Store each connection with server-authorized role/entity memberships
    in DynamoDB; never trust room or user identifiers supplied by a
    client.
-   Authorize subscription and message routes server-side.
-   Remove connection records on `$disconnect` and remove stale
    connections after API Gateway returns `410 Gone`.

The Phase 0 WebSocket Lambda is only a placeholder and intentionally
rejects `$connect` with `401`. It does not yet authenticate, persist
connections, or broadcast events.

### Event reliability

WebSocket events are not the database. Emit only after successful writes.
Include an event ID and entity version/timestamp. On reconnect, clients
should fetch current state from REST endpoints. For stronger delivery
guarantees, consider a DynamoDB outbox/event record written in the same
transaction as the business update, then publish it asynchronously.

## 13. Admin map

### Layers

-   Collection centres and their available stock
-   Shelters and their open requests/urgency
-   Volunteers, subject to privacy and authorization
-   Active delivery routes
-   Shortage/surplus heatmap

### Admin actions

-   Filter by item type, status, and priority.
-   Open marker details.
-   Ask matching engine for candidate allocations.
-   Review route and volunteer suggestions.
-   Approve or reject recommendations.
-   Reassign eligible deliveries.
-   Mark an emergency priority.
-   View an audit trail of manual overrides.

### Map privacy

Show precise volunteer locations only to dispatchers who need them.
Consider approximate or hidden shelter coordinates in public-facing
views. Do not expose beneficiary identities.

## 14. Frontend implementation

### Application routing

Example route structure:

``` text
/login
/donor
/donor/donations
/donor/donations/:id
/centre
/centre/inventory
/centre/bundles
/shelter
/shelter/requests
/shelter/requests/:id
/volunteer
/volunteer/tasks
/volunteer/tasks/:id
/admin
/admin/map
/admin/requests
/admin/inventory
/admin/deliveries
/admin/analytics
```

Guard routes for usability, but enforce authorization again in the API.

### Shared frontend services

-   `apiClient`: token handling, base URL, consistent errors
-   `socketClient`: authenticated connection and reconnect
-   `mapService`: marker conversion and layer filters
-   `uploadService`: pre-signed S3 upload
-   `qrService`: QR generation and scan handling
-   `routeService`: route requests and display data

### Admin dashboard layout

Recommended layout:

-   Main area: interactive map
-   Left panel: filters and layers
-   Right panel: selected entity/request details
-   Top row: inventory, open requests, active deliveries, available
    volunteers
-   Alert area: critical shortages and delayed deliveries

Make map markers actionable. A map that only displays decorative pins
does not demonstrate logistics coordination.

## 15. Notifications

Use in-app API Gateway WebSocket updates for active sessions and push/SMS/email
providers only where useful.

Notify users about:

-   Donation pickup scheduling
-   Donation verification/rejection
-   Reservation success/failure
-   Task assignment/reassignment
-   Shelter request changes affecting a delivery
-   Pickup reminder
-   Delivery completion
-   Emergency dispatch

Avoid sending sensitive location or beneficiary information in
notification text.

## 16. Demand intelligence

Build this only after reliable inventory and request history exist.

### MVP rule-based forecast

Estimate days until stockout:

``` text
estimatedDaysRemaining =
  currentUsableInventory / max(averageDailyConsumption, smallPositiveValue)
```

Create urgency bands using configurable thresholds. Include incoming
confirmed deliveries in the calculation where appropriate.

### Optional ML version

Potential features:

-   Current usable inventory
-   Recent consumption rate
-   Number of people served
-   Historical demand by day/week
-   Seasonality
-   Weather forecast features, if a reliable data source is available

Potential outputs:

-   Forecast demand over the next time window
-   Expected stockout date
-   Confidence interval or uncertainty indicator

Evaluate on held-out historical data. If there is no representative
dataset, label outputs as illustrative estimates and do not claim
validated predictive performance.

## 17. Analytics

Useful admin metrics:

-   Total goods received
-   Available / reserved / in-transit / delivered quantities
-   Open and fulfilled shelter requests
-   Median time from request to allocation
-   Median time from pickup to delivery
-   Delivery completion rate
-   Unfulfilled demand by item type and region
-   Inventory adjustment and cancellation counts

Use consistent definitions and time windows. Do not count a reservation
as a completed delivery.

## 18. Testing plan

### Unit tests

-   State transition validation
-   Matching score calculations
-   Geohash candidate filtering
-   Quantity and capacity validation
-   Role/permission policies

### Integration tests

-   Donation verification updates inventory.
-   Reservation creates the correct records.
-   Reservation cancellation restores stock once.
-   Expiry job releases stock once.
-   Pickup moves stock out of centre inventory.
-   Delivery confirmation finalizes custody.
-   Shelter change updates unpicked allocations.
-   Admin reassignment writes an audit event.

### Concurrency tests

Run two or more simultaneous claims against the same inventory item.
Assert that:

``` text
sum(successful reservation quantities) <= initial available quantity
```

Also test a pickup racing with reservation expiry and a repeated API
request with the same idempotency key.

### End-to-end test

1.  Donor creates donation.
2.  Centre verifies donation.
3.  Shelter submits request.
4.  Admin obtains matching recommendations.
5.  Volunteer reserves stock.
6.  Volunteer scans pickup QR.
7.  Shelter changes its remaining need.
8.  Admin approves reallocation of eligible unpicked goods.
9.  Volunteer completes delivery.
10. Admin sees updated map and analytics.

## 19. Security checklist

-   Verify JWT/Cognito tokens on every protected route.
-   Apply server-side role and resource ownership checks.
-   Use least-privilege IAM roles.
-   Keep secrets out of Git and frontend builds.
-   Use private S3 objects and short-lived pre-signed URLs.
-   Validate all input with a schema library.
-   Rate-limit authentication, claims, and upload URL creation.
-   Use idempotency keys for retryable state-changing operations.
-   Keep an audit trail for inventory and administrative changes.
-   Minimize and restrict location data.
-   Avoid logging access tokens, private user details, or signed URLs.

## 20. Deployment plan

The target deployment is AWS Amplify Hosting for the frontend, API
Gateway HTTP API + Lambda for REST, API Gateway WebSocket API + Lambda
for realtime, Cognito for identity, DynamoDB for operational state, and
private S3 for files. Keep the REST backend a modular monolith. AWS SAM
defines the stack in `infrastructure/template.yaml`.

The Phase 0 development commands, required parameters, resource checks,
and cautious cleanup procedure are in
[Track D Phase 0 infrastructure](./docs/PHASE0_INFRASTRUCTURE.md).
Deployment is an explicit operator action. The SAM template includes the Phase 2 expiry worker and its one-minute EventBridge Scheduler invocation. Deploy the updated stack to enable scheduled release in AWS.

### Operational considerations

-   Configure DynamoDB capacity mode appropriate to the expected demo
    workload.
-   Monitor throttling and transaction cancellation rates.
-   Add request IDs to logs.
-   Set S3 CORS narrowly for the frontend origin.
-   Use HTTPS in deployed environments.
-   Keep the WebSocket API Gateway URL and frontend origin configured
    separately.

## 21. 72-hour implementation schedule

The following is a suggested schedule for a four-person team. For three
people, combine cloud/testing responsibilities with backend or algorithm
work.

  -----------------------------------------------------------------------
  Time                    Work                    Deliverable
  ----------------------- ----------------------- -----------------------
  0--6 h                  Scope, access patterns, Running skeleton
                          repo, AWS setup, API    
                          contracts               

  6--18 h                 Auth, roles, donation,  Core records flow
                          shelter, inventory APIs 

  18--30 h                Role dashboards, admin  First end-to-end path
                          map, volunteer          
                          workflow, QR            

  30--42 h                Transactions,           Correct resource
                          reservation expiry,     allocation
                          matching, dispatch      

  42--54 h                Socket updates, route   Live logistics
                          optimization, emergency 
                          workflow                

  54--64 h                Concurrency,            Stable release
                          integration,            candidate
                          deployment, demo data   

  64--72 h                UI polish, bug fixes,   Competition demo
                          rehearsal, presentation 
  -----------------------------------------------------------------------

### Team ownership

**Member 1 --- Frontend** - React setup and shared components - Donor,
shelter, and volunteer views - Admin map and dashboard - API integration

**Member 2 --- Backend and DynamoDB** - Table/index design - Express API
and authorization - Donation and inventory modules - Atomic reservations
and state transitions

**Member 3 --- Algorithms** - Geohash candidate search - Supply-demand
matching - Volunteer suitability - Route optimization and optional
demand estimation

**Member 4 --- Integration and cloud** - S3 uploads and QR workflow -
API Gateway WebSocket - AWS deployment and IAM - Test automation, demo
data, and QA

For a three-person team, Member 3 can own QR/S3 or Member 1 can own map
visualization while Member 2 owns deployment. Assign one person clear
final integration ownership.

## 22. Winning demo script

Use one connected scenario rather than separate feature tours.

### Scene 1 --- Donation enters the system

A donor submits 30 blankets. A centre verifies the goods. The inventory
count increases and a QR-coded bundle appears.

### Scene 2 --- A shelter needs help

A shelter requests 50 blankets and 20 jackets. The admin map highlights
the shelter and shows nearby suitable stock.

### Scene 3 --- Matching and claim protection

The matching engine recommends a centre and volunteer. Two volunteers
attempt to reserve the same stock; one succeeds and the other receives a
clear insufficient-stock/conflict response.

### Scene 4 --- Requirements change

The shelter reduces its blanket requirement. The engine recalculates
outstanding demand and proposes an alternative allocation for unpicked
goods. The admin reviews and approves the change.

### Scene 5 --- Delivery proof

The volunteer scans the bundle at pickup, completes the delivery, and
the shelter confirms the quantity received. The admin dashboard updates.

### What to emphasize to judges

-   The inventory cannot be double-claimed.
-   Every quantity transition is auditable.
-   The map is an operational command centre, not decoration.
-   Recommendations respond to changing demand.
-   Administrators retain control over exceptional decisions.
-   Metrics distinguish donated, reserved, picked-up, and delivered
    goods.

## 23. Definition of done

The MVP is ready for judging when:

-   [ ] All four user roles can complete their core workflows.
-   [ ] Donation verification updates inventory correctly.
-   [ ] Shelters can create and change requests.
-   [ ] Volunteers can claim eligible work.
-   [ ] Concurrent claims cannot oversell stock.
-   [ ] Expired reservations release inventory once.
-   [ ] Pickup and delivery are separate verified transitions.
-   [ ] Admin map displays live operational entities.
-   [ ] Matching recommendations use current data and are revalidated
    before allocation.
-   [ ] Admin can approve or override a recommendation.
-   [ ] A complete donor-to-shelter scenario works in the deployed
    environment.
-   [ ] Demo data and presentation are ready.

## 24. Engineering decisions to document as the project evolves

Keep this section updated when implementation choices are finalized:

  Decision             Current proposal            Final implementation
  -------------------- --------------------------- ----------------------
  Authentication       Cognito JWT + role groups   Implemented; live role verification pending
  DynamoDB table       Single table `BlanketRun`   Dev stack deployed; Lambda access verification pending
  GSIs                 GSI1 / GSI2 / GSI3          SAM/local schema defined; live access verification pending
  File storage         Private S3 bucket           Dev stack deployed; resource verification pending
  Realtime             API Gateway WebSocket       Placeholder only; auth/broadcast deferred
  Reservation expiry   EventBridge + Lambda        Implemented in SAM and backend
  Routing              Amazon Location Service     TODO
  Deployment           Amplify + API Gateway       Dev stack deployed; live API and Amplify verification pending
  Demand prediction    Optional SageMaker AI       TODO

------------------------------------------------------------------------

**Build order recommendation:** First make donation verification,
inventory, shelter requests, reservation, pickup, and delivery work
end-to-end. Then add the admin map and matching recommendations. Finish
with route optimization, forecasting, and visual polish. A correct,
demonstrable logistics workflow is more valuable than a large set of
disconnected features.
