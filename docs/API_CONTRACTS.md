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
  "success": true,
  "status": "healthy",
  "service": "blanket-run-backend",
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

### `PATCH /requests/:id` & `POST /requests/:id/cancel`
- **Access:** Owning `SHELTER_OPERATOR` | `ADMIN`
- **Behavior:** Recalculates outstanding demand; atomically releases unpicked reservations back to `available`, while preserving `pickedUp` volunteer custody and flagging for admin reallocation.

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

### `PATCH /volunteers/status` & `GET /volunteers/tasks`
- **Access:** `VOLUNTEER`
- **Status Request:** `{ "status": "AVAILABLE" | "BUSY" | "OFFLINE", "location"?: GeoPoint }`

### `POST /reservations`
- **Access:** `VOLUNTEER` | `ADMIN`
- **Required Header:** `Idempotency-Key`
- **Request:** `{ "centerId": "C101", "itemType": "BLANKET", "quantity": 15, "requestId": "R501", "bundleId"?: "B101" }`
- **Response `201`:** `Reservation` (`status: "ACTIVE"`, `expiresAt`)
- **Conflict `409`:** `INSUFFICIENT_INVENTORY` if `available < quantity`

### `POST /reservations/:id/confirm` & `POST /reservations/:id/cancel`
- **Access:** Reservation owner (`VOLUNTEER`) | `ADMIN`

### `POST /deliveries/:id/pickup`
- **Access:** Assigned `VOLUNTEER`
- **Request:** `{ "qrTokenId": string }`
- **Behavior:** Resolves bundle token, validates assignment & reservation state, moves `reserved -> pickedUp` atomically. Returns `409 ALREADY_SCANNED` on duplicate scan.

### `POST /deliveries/:id/complete`
- **Access:** Assigned `VOLUNTEER` | Owning `SHELTER_OPERATOR`
- **Request:** `{ "deliveredQuantity": number, "notes"?: string }`
- **Behavior:** Moves `pickedUp -> delivered` and updates request fulfilled totals; handles partial deliveries explicitly.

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
        "source": "OSRM"
      }
    }
  ],
  "generatedAt": "2026-12-17T14:05:00.000Z"
}
```
> **Note:** `availableAtQueryTime` is advisory from GSI/reads; `POST /dispatch/assign` and `POST /reservations` MUST revalidate inside DynamoDB `TransactWriteItems`.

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
