# Blanket Run — API Contracts (`/api/v1`)

> **Phase 0 Contract Document (Track C & Track B Alignment)**
> Derived from [README.md](../README.md), [IMPLEMENTATION.md](../IMPLEMENTATION.md), and [PLAN.MD](../PLAN.MD).
> All endpoints are prefixed with `/api/v1` unless noted.

---

## 1. Conventions & Error Envelope

### Headers
- `Authorization: Bearer <token>` — Required on all protected endpoints. Backend derives `userId` and `role` exclusively from the verified token.
- `Idempotency-Key: <uuid>` — Required on `POST /reservations` (and recommended on retryable state-changing writes).
- `Content-Type: application/json`

### Standard Error Response
```json
{
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "The requested quantity is no longer available.",
    "details": {}
  }
}
```

### Standard Error Codes & HTTP Statuses
| HTTP | Code | Meaning |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Schema, quantity, coordinate, or query parameter validation failure |
| `401` | `UNAUTHORIZED` | Missing, expired, or invalid token |
| `403` | `FORBIDDEN` | Authenticated actor lacks role or resource ownership permission |
| `404` | `NOT_FOUND` | Requested entity does not exist |
| `409` | `INSUFFICIENT_INVENTORY` | Concurrent claim or insufficient `available` stock |
| `409` | `ALREADY_SCANNED` | QR bundle token has already transitioned past expected state |
| `409` | `STATE_CONFLICT` | Idempotency conflict or concurrent modification |
| `422` | `INVALID_TRANSITION` | Semantically invalid lifecycle state transition |
| `429` | `RATE_LIMITED` | Rate limit exceeded |
| `500` | `INTERNAL_ERROR` | Unexpected server failure |

---

## 2. Shared Enums & Value Objects

- **Role:** `DONOR` | `CENTRE_OPERATOR` | `SHELTER_OPERATOR` | `VOLUNTEER` | `ADMIN`
- **ItemType:** `BLANKET` | `JACKET`
- **ItemCondition:** `NEW` | `GOOD` | `FAIR`
- **FulfilmentMethod:** `PICKUP` | `DROPOFF`
- **UrgencyLevel:** `CRITICAL` | `HIGH` | `MEDIUM` | `LOW`
- **GeoPoint:** `{ "latitude": number, "longitude": number }` (`lat` in `[-90, 90]`, `lng` in `[-180, 180]`)

---

## 3. Health & Authentication

### `GET /health`
Public liveness check for local dev, API Gateway + Lambda, and frontend connectivity pill.
- **Response `200`:**
```json
{
  "status": "ok",
  "service": "blanket-run-api",
  "timestamp": "2026-12-17T14:00:00.000Z"
}
```

### `GET /health/ready`
- **Access:** Authenticated
- **Behavior:** Verifies DynamoDB base-table access, queries GSI1, GSI2, and GSI3 by partition key (no table scan), and exercises conditional transactional write/delete access with a short-lived probe item.
- **Response `200`:** `{ "status": "ok", "service": "blanket-run-api", "dependencies": { "dynamodb": "ok", "indexes": ["GSI1", "GSI2", "GSI3"] } }`
- **Response `503`:** DynamoDB or a required index/permission is unavailable.

### `POST /auth/register` / `POST /auth/login`
*(Used when running verified JWT auth; skipped if Cognito Hosted UI handles auth directly.)*
- **Login Request:** `{ "email": string, "password": string }`
- **Response `200`:** `{ "token": string, "user": UserProfile }`

### `GET /auth/me`
- **Access:** Authenticated
- **Identity:** API Gateway's Cognito JWT authorizer claims in Lambda; locally, an ID token verified against the configured Cognito User Pool issuer and app client.
- **Role:** Exactly one of the `DONOR`, `CENTRE_OPERATOR`, `SHELTER_OPERATOR`, `VOLUNTEER`, or `ADMIN` Cognito groups is required.
- **Response `200`:**
```json
{
  "userId": "U101",
  "name": "Asha Volunteer",
  "email": "asha@example.org",
  "role": "VOLUNTEER",
  "centerId": null,
  "shelterId": null
}
```

### `PATCH /auth/profile`
- **Access:** Authenticated (updates own display name/phone/home coordinates; cannot change `role`).

---

## 4. Donations & S3 Uploads

### `POST /donations/upload-url`
- **Access:** `DONOR`
- **Request:** `{ "contentType": "image/jpeg" | "image/png" | "image/webp", "fileSizeBytes": number }`
- **Response `201`:** `{ "uploadUrl": string, "objectKey": string, "expiresInSeconds": 300 }`

### `POST /donations`
- **Access:** `DONOR`
- **Request:**
```json
{
  "items": [
    { "itemType": "BLANKET", "quantity": 10, "condition": "GOOD" },
    { "itemType": "JACKET", "quantity": 5, "condition": "NEW" }
  ],
  "fulfilmentMethod": "PICKUP",
  "pickupLocation": { "latitude": 25.5941, "longitude": 85.1376 },
  "photoKeys": ["donations/U101/photo-1.jpg"],
  "notes": "Packed in labelled bags"
}
```
- **Response `201`:** `Donation` (`status: "CREATED"`)

### `GET /donations/my`
- **Access:** `DONOR`

### `GET /donations/:id`
- **Access:** Owner `DONOR`, assigned `CENTRE_OPERATOR`, or `ADMIN`

### `POST /donations/:id/verify`
- **Access:** `CENTRE_OPERATOR`
- **Request:**
```json
{
  "centerId": "C101",
  "decision": "ACCEPT",
  "verifiedItems": [
    { "itemType": "BLANKET", "quantity": 10, "condition": "GOOD" }
  ],
  "notes": "Clean and dry"
}
```
- **Behavior:** Atomically moves donation to `ADDED_TO_INVENTORY` (or `REJECTED`) and increments `totalReceived` + `available` on `CENTER#<centerId> / STOCK#<itemType>`.

---

## 5. Centres, Inventory & Bundles

### `GET /centres`
- **Access:** Authenticated
- **Response `200`:** `{ "centres": CentreProfile[] }`

### `GET /centres/nearby` *(Track C Geospatial)*
- **Access:** Authenticated (`VOLUNTEER`, `CENTRE_OPERATOR`, `SHELTER_OPERATOR`, `ADMIN`)
- **Query Params:**
  - `lat` (number, required)
  - `lng` (number, required)
  - `radiusKm` (number, optional, default `15`, max `200`)
  - `itemType` (`BLANKET` | `JACKET`, optional)
  - `minAvailable` (number, optional, default `0`)
  - `limit` (number, optional, default `20`, max `100`)
- **Behavior:** Queries five-character geohash cells on `GSI2`, deduplicates active centres, filters by exact Haversine distance, and sorts by distance then centre ID before applying `limit`.
- **Stock:** With `itemType`, includes that stock type and applies `minAvailable` to it. Without `itemType`, a positive `minAvailable` requires at least one stock type to meet the threshold. Missing stock counts as zero.
- **Query limits:** Radius must be positive. A search covering more than 1,024 cells returns `422 VALIDATION_ERROR` before querying DynamoDB. Reduce the radius and retry. Other malformed query parameters also return `422`.
- **Centre provisioning:** Set `GSI2PK=GEO#<five-character geohash>` and `GSI2SK=CENTER#<centerId>` on each centre profile. Existing unindexed profiles require those attributes before they can appear in nearby results.
- **Response `200`:** The payload below is returned in `{ "success": true, "data": ... }`.
```json
{
  "origin": { "latitude": 25.5941, "longitude": 85.1376 },
  "radiusKm": 15,
  "centres": [
    {
      "centerId": "C101",
      "name": "Patna Junction Relief Hub",
      "location": { "latitude": 25.6039, "longitude": 85.1372 },
      "geohash": "tus9",
      "distanceKm": 1.09,
      "inventory": {
        "BLANKET": { "available": 60, "reserved": 20, "pickedUp": 10, "delivered": 10, "totalReceived": 100 }
      }
    }
  ]
}
```

### `GET /centres/:id/inventory`
- **Access:** `CENTRE_OPERATOR` (own centre) | `ADMIN`

### `POST /centres/:id/stock`
- **Access:** `CENTRE_OPERATOR` (own centre)
- **Request:** `{ "itemType": "BLANKET", "delta": number, "reason": "VERIFIED_DONATION" | "DAMAGED" | "AUDIT_ADJUSTMENT", "referenceId"?: string }`

### `POST /bundles` & `GET /centres/:id/bundles`
- **Access:** `CENTRE_OPERATOR` | `ADMIN`
- **Create Request:** `{ "centerId": "C101", "itemType": "BLANKET", "quantity": 15, "donationId"?: string }`
- **Response `201`:** `{ "bundleId": "B101", "qrTokenId": "opaque-random-token", "status": "AVAILABLE", ... }`

---

## 6. Shelters & Requests

### `POST /shelters` & `GET /shelters/:id`
- **Access:** `ADMIN` (create) | Authorized (`GET`)

### `POST /shelters/:id/requests`
- **Access:** `SHELTER_OPERATOR` (own shelter) | `ADMIN`
- **Request:** `{ "itemType": "BLANKET", "quantity": 50, "urgency": "CRITICAL", "notes"?: string }`
- **Response `201`:** `ShelterRequest` (`status: "OPEN"`, `allocatedQuantity: 0`, `deliveredQuantity: 0`)

### `GET /requests/open`
- **Access:** `ADMIN`, `VOLUNTEER`, `CENTRE_OPERATOR`, `SHELTER_OPERATOR`
- **Query Params:** `urgency?`, `itemType?`, `limit?`

### Request management

- `GET /shelters/:id/requests` lists all requests for the owning operator or an administrator, including fully allocated and fulfilled requests.
- `GET /requests/:id` returns an individual request with the same ownership rules.
- `PATCH /requests/:id` and `POST /requests/:id/cancel` reject changes that would invalidate committed allocations or quantities already received. Dynamic reallocation is scheduled for Phase 3.

---

## 7. Volunteers, Reservations & Deliveries

### `GET /volunteers/nearby` *(Track C Geospatial)*
- **Access:** `ADMIN`
- **Query Params:**
  - `lat` (number, required)
  - `lng` (number, required)
  - `radiusKm` (number, optional, default `15`, max `200`)
  - `minCapacity` (number, optional, default `1`)
  - `onlyAvailable` (boolean, optional, default `true`)
  - `limit` (number, optional, default `20`, max `100`)
- **Behavior:** Queries `GSI3` for available volunteers by geohash prefix, or `GSI2` when `onlyAvailable=false`. Results are deduplicated, filtered by exact distance and capacity, and sorted by distance then volunteer ID before applying `limit`.
- **Query limits:** The same positive radius and 1,024-cell limit apply. Supply `onlyAvailable` as `true` or `false`.
- **Response `200`:** The payload below is returned in `{ "success": true, "data": ... }`.
```json
{
  "origin": { "latitude": 25.5941, "longitude": 85.1376 },
  "radiusKm": 15,
  "volunteers": [
    {
      "volunteerId": "V101",
      "name": "Ravi Kumar",
      "status": "AVAILABLE",
      "vehicleType": "CAR",
      "capacityUnits": 40,
      "distanceKm": 2.4,
      "geohash": "tus9"
    }
  ]
}
```

### Volunteer profile and dispatch

- `GET /volunteers/me` and `PUT /volunteers/profile` read and save the authenticated volunteer’s profile, including vehicle, carrying capacity and coordinates.
- `PATCH /volunteers/status` accepts `{ "status": "AVAILABLE" | "OFFLINE", "latitude"?: number, "longitude"?: number }`.
- `GET /volunteers/offers` returns eligible claims for the signed-in volunteer. Pages advance by shelter request, so a page can contain multiple centre or item choices per request and can be empty with a remaining cursor.
- `GET /volunteers/tasks` lists that volunteer’s deliveries. `GET /deliveries/:id` returns an individual delivery to the assigned volunteer. The delivery includes its reservation and bundle IDs, deadline, quantities, stage and pending receipt if present.

### `POST /reservations`

- **Access** — `VOLUNTEER` or `ADMIN`. An administrator supplies `volunteerId`. Volunteers claim for their authenticated identity.
- **Required header** — `Idempotency-Key`. Identical retries by the same actor replay the original response. Changing input under the same key returns `409 STATE_CONFLICT`.
- **Request** — `{ "centerId": "C101", "itemType": "BLANKET", "quantity": 15, "requestId": "R501", "bundleId"?: "B101", "volunteerId"?: "V101" }`.
- **Response** — `201` with reservation `data`, including `status: "ACTIVE"`, `deliveryId`, `bundleId` and a ten-minute pickup deadline. An explicit bundle must be claimed whole. Where no bundle is specified, the transaction creates a QR bundle from unbundled units.
- **Conflicts** — Loss of stock or the requested bundle returns `409 INSUFFICIENT_INVENTORY`. A volunteer can have one unfinished delivery. The maximum distance for each leg is 25 km.

### `POST /reservations/:id/confirm` and `POST /reservations/:id/cancel`

The assigned volunteer or an administrator can accept a reservation before the pickup deadline. Acceptance changes the reservation to `CONFIRMED` and the delivery to `PICKUP_PENDING`. The original deadline still applies. Cancellation is available for unpicked reservations and releases the stock, bundle and volunteer once.

### `POST /deliveries/:id/pickup`

The assigned volunteer supplies `{ "qrTokenId": string }` for an accepted reservation. Pickup moves `reserved → pickedUp` and records the bundle’s custodian. A second scan returns `409 ALREADY_SCANNED`.

### `GET /shelters/receipts` and `POST /deliveries/:id/complete`

The receipt list shows pending reports for shelters owned by the authenticated operator. The completion endpoint requires an `Idempotency-Key` for both stages.

1. The assigned volunteer submits `{ "deliveredQuantity": number, "notes"?: string }` to report a drop-off. The delivery response includes the pending `receiptId`. Only one report can be pending at a time.
2. The owning operator submits `{ "receiptId": string, "deliveredQuantity": number, "notes"?: string }` with the actual quantity, from zero through the reported quantity. A mismatch requires notes.
3. Confirmation moves only received units from `pickedUp` to `delivered` and updates request fulfillment. The remaining units stay in volunteer custody on the same delivery. The delivery closes when the remaining quantity reaches zero.

---

## 8. Matching, Routing & Dispatch *(Track C + Track B)*

### `POST /matching/recommend` *(Track C)*
- **Access:** `ADMIN`
- **Request:**
```json
{
  "requestId": "R501",
  "maxRadiusKm": 25,
  "allowSplitAllocation": false,
  "limit": 5
}
```
- **Response `200`:**
```json
{
  "requestId": "R501",
  "itemType": "BLANKET",
  "outstandingQuantity": 30,
  "recommendations": [
    {
      "rank": 1,
      "score": 0.87,
      "scoreBreakdown": {
        "deliveryFeasibility": 0.91,
        "urgency": 1.0,
        "stockSuitability": 0.85,
        "volunteerSuitability": 0.62
      },
      "allocations": [
        {
          "centerId": "C101",
          "centerName": "Patna Junction Relief Hub",
          "allocatedQuantity": 30,
          "availableAtQueryTime": 60
        }
      ],
      "volunteer": {
        "volunteerId": "V101",
        "name": "Ravi Kumar",
        "vehicleType": "CAR",
        "capacityUnits": 40
      },
      "routeEstimate": {
        "distanceKm": 6.4,
        "durationMinutes": 16,
        "source": "HAVERSINE"
      }
    }
  ],
  "generatedAt": "2026-12-17T14:05:00.000Z"
}
```
Phase 2 rankings use one centre per recommendation and may propose fewer units than requested. Each allocation can include a whole `bundleId`. `itemType` is optional and defaults to the first line with outstanding demand. `maxRadiusKm` defaults to 25 and can be reduced. `allowSplitAllocation` accepts `false`. `routeEstimate.source` is `HAVERSINE`, with duration estimated at 25 km/h. The reservation transaction revalidates eligibility and all affected quantities.

### `POST /routes/optimize` *(Track C)*
- **Access:** `VOLUNTEER` | `ADMIN`
- **Request:**
```json
{
  "origin": { "latitude": 25.6039, "longitude": 85.1372 },
  "stops": [
    { "stopId": "S101", "label": "Gandhi Maidan Shelter", "location": { "latitude": 25.6155, "longitude": 85.1415 } },
    { "stopId": "S102", "label": "Kankarbagh Night Shelter", "location": { "latitude": 25.5861, "longitude": 85.1583 } }
  ],
  "roundTrip": false
}
```
- **Response `200`:**
```json
{
  "orderedStops": [
    {
      "sequence": 1,
      "stopId": "S101",
      "label": "Gandhi Maidan Shelter",
      "location": { "latitude": 25.6155, "longitude": 85.1415 },
      "legDistanceKm": 1.4,
      "legDurationMinutes": 4
    },
    {
      "sequence": 2,
      "stopId": "S102",
      "label": "Kankarbagh Night Shelter",
      "location": { "latitude": 25.5861, "longitude": 85.1583 },
      "legDistanceKm": 3.8,
      "legDurationMinutes": 11
    }
  ],
  "totalDistanceKm": 5.2,
  "totalDurationMinutes": 15,
  "source": "OSRM",
  "geometry": null
}
```
- **Fallback rule:** If `OSRM_BASE_URL` times out (>3s) or fails, return nearest-neighbour ordering using Haversine distance with `"source": "HAVERSINE_ESTIMATE"`—never label straight-line estimates as driving distance.

### `POST /dispatch/assign` & `POST /dispatch/reassign`
- **Access:** `ADMIN`
- **Request:** `{ "requestId": "R501", "centerId": "C101", "volunteerId": "V101", "quantity": 30, "overrideReason"?: string }`

---

## 9. Admin Operations & Analytics

### `GET /admin/map-data`
- **Access:** `ADMIN`
- **Query Params:** `itemType?`, `urgency?`, `status?`
- **Response `200`:** `{ "centres": [...], "shelters": [...], "volunteers": [...], "activeDeliveries": [...] }`

### `GET /admin/analytics`
- **Access:** `ADMIN`
- **Response `200`:** Totals (`totalReceived`, `available`, `reserved`, `pickedUp`, `delivered`), open vs fulfilled request counts, median allocation & delivery times, completion rate, demand intelligence bands (`estimatedDaysRemaining`).

### `POST /admin/emergency`
- **Access:** `ADMIN`
- **Request:** `{ "requestId": "R501", "reason": string }`
