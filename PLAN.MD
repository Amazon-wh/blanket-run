# Blanket Run — Hackathon Execution & Task Distribution Plan

> **Source of truth:** Derived from [README.md](./README.md) and [IMPLEMENTATION.md](./IMPLEMENTATION.md).
> **Core Principle:** Build a correct, end-to-end **Donate → Verify → Inventory → Match → Reserve → Pick up → Deliver → Confirm** workflow first. A working, race-condition-safe logistics loop beats half-finished extra features every time.

---

## 1. Team Tracks & Ownership

Designed for a **4-person team**. If you have **3 people**, merge **Track C** and **Track D** (or have Track A own the Map UI while Track B owns Cloud/Deployment and Track C owns Matching + QR/S3). Assign **one person** as final Integration Lead for Phase 5.

| Track | Role Title | Primary Ownership | Key Modules / Directories |
| :--- | :--- | :--- | :--- |
| **Track A** | **Frontend & Map UX** | React + TypeScript + Tailwind UI, 5 role views, multilingual i18next UI, Leaflet/MapLibre Admin Command Map + supply/demand heatmap, API and WebSocket client integration | `frontend/src/features/*`, `components/`, `services/`, `frontend/src/locales/*` |
| **Track B** | • **Backend Core & Data** | Stateless Express-on-Lambda modular monolith (`app.ts` + `lambda.ts`), Cognito/JWT auth and RBAC, DynamoDB single-table & conditional transactions, Donations, Inventory, Shelters, Reservations, Deliveries | `backend/src/modules/{auth,donations,inventory,shelters,volunteers,reservations,dispatch,analytics}`, `backend/src/lambda.ts` |
| **Track C** | **Algorithms & Routing** | Geohash + Haversine lookup, supply–demand matching, Amazon Location routing/fallback, rule-based demand estimation, optional workload and demand enhancements | `backend/src/modules/{matching,routes}`, `utils/geo*`, optional `ml/` |
| **Track D** | **Cloud, Lambda Infra, Realtime, QR/S3 & QA** | AWS SAM setup (API Gateway HTTP/WebSocket APIs + Lambda, DynamoDB, S3, Cognito, EventBridge, SQS/SNS), S3 presigned uploads, Bundle QR, realtime WebSocket handlers, expiry Scheduler, monitoring, concurrency/E2E tests, seed data | `infrastructure/`, `backend/src/lambdas/{expiry,websocket}`, `backend/src/modules/{bundles,realtime}`, `tests/` |

### 3-Person Team Fallback Mapping
- **Person 1 (Frontend + Map):** All of Track A.
- **Person 2 (Backend + Lambda/Cloud):** Track B + SAM/Serverless Lambda & DynamoDB deployment from Track D.
- **Person 3 (Algorithms + Realtime/QR/QA):** Track C + WebSocket/Realtime, S3/QR endpoints, seed scripts, and concurrency tests from Track D.

---

## 2. Hour-0 Alignment Decisions (Lock Before Writing Code)

Spend the first **30 minutes** agreeing on these 6 items so nobody gets blocked later:

1. **Lambda Backend Architecture (Lock Local + Prod Parity):**
   - **REST API Lambda:** Keep the Express modular monolith stateless in `app.ts` and wrap it with `serverless-http` in `lambda.ts` behind **Amazon API Gateway (HTTP API)**. Locally, run `server.ts` (`npm run dev`) for fast hot-reload; in AWS, deploy the same modules via **AWS SAM** or **Serverless Framework**.
   - **Worker Lambdas:** Run **Reservation Expiry** as a dedicated Lambda triggered by **Amazon EventBridge Scheduler** (every 1 min). Optionally trigger async audit/alert notifications via EventBridge or DynamoDB Streams.
   - **Real-Time Transport:** Keep the existing **API Gateway WebSocket API + Lambda** path (`$connect`, `$disconnect`, `$default`) as the primary serverless implementation. Store connection records in `BlanketRun` and push via `ApiGatewayManagementApiClient`; do not add AppSync or an extra WebSocket host just for alignment.
   - Abstract broadcasting behind a `realtime.emit(...)` service interface so Track B never couples to the transport. Polling is only a late fallback, not the target architecture.
2. **Authentication Strategy:**
   - Target **Amazon Cognito** for sign-in and role-aware access. Use Cognito groups or an approved role claim for the five application roles (Donor, Centre Operator, Shelter Operator, Volunteer, Admin), plus API Gateway JWT authorization where practical. **Rule:** Backend middleware must derive `userId` and `role` strictly from verified Cognito/JWT claims—never trust `role` or `userId` in a request body.
3. **Database Environment:**
   - Use a shared AWS dev DynamoDB table `BlanketRun` in a single region (e.g., `ap-south-1`), **or** Docker `dynamodb-local` for offline speed with an identical table/GSI creation script in `infrastructure/dynamodb/`.
4. **API Contract & Shared Types:**
   - Lock `/api/v1` request/response shapes and error format (`{ error: { code, message } }`) in Phase 0. Use `409 Conflict` (`INSUFFICIENT_INVENTORY`, `ALREADY_SCANNED`, `STATE_CONFLICT`) consistently so the UI displays clean conflict messages.
5. **Non-Negotiable Inventory Invariant:**
   - Maintain per centre + item type: `totalReceived = available + reserved + pickedUp + delivered`.
   - Picked-up goods **never** return to `available` automatically if a shelter cancels—only unpicked reservations release back to `available`.
6. **Timebox Scaling:**
   - The timeline below uses a **72-hour** hackathon layout (matching `IMPLEMENTATION.md` §21). For a **24h / 36h / 48h** hackathon, compress the hour stamps proportionally and apply the **Scope Cut Guide** in Section 6 early.

---

## Target AWS-Oriented Architecture

- **Frontend:** React + TypeScript + Tailwind CSS, with React Router and Leaflet/MapLibre for interactive map rendering.
- **Frontend hosting:** AWS Amplify Hosting; Vercel or S3+CloudFront may be used only as a short-term fallback if Amplify setup blocks a core demo.
- **Identity:** Amazon Cognito with role-based access control for the five application roles.
- **Backend:** A stateless Node.js/TypeScript Express modular monolith wrapped as a Lambda through `serverless-http`. Keep this REST API modular; do not split it into unnecessary microservices.
- **API:** Amazon API Gateway HTTP API for REST and the existing API Gateway WebSocket API for realtime updates. Do not add AWS AppSync alongside this stack.
- **Data:** Amazon DynamoDB with the single-table `BlanketRun` design and focused GSIs. DynamoDB remains the operational source of truth.
- **Files:** Amazon S3 private buckets with presigned uploads and narrow CORS.
- **Events and async work:** DynamoDB Streams + Amazon EventBridge for change/audit workflows; Amazon SQS queues with dead-letter queues for retriable asynchronous jobs where useful; Amazon SNS for alerts where useful.
- **Reservation expiry:** Amazon EventBridge Scheduler invokes a dedicated Lambda. DynamoDB TTL is cleanup only and must never release reserved stock.
- **Routing:** Amazon Location Service for route calculation/distance/time, Route Matrix, and waypoint optimization where supported. Leaflet/MapLibre remains the frontend renderer and OpenStreetMap tiles remain a practical display choice.
- **Observability:** Amazon CloudWatch logs, metrics, alarms, and retained Lambda logs.
- **Infrastructure:** AWS SAM is the preferred target; the existing Serverless Framework remains acceptable if it is already established.

### Feature Priorities

| Priority | Scope |
| :--- | :--- |
| **P0 - Mandatory** | Cognito-backed authentication/RBAC, donation verification and inventory, shelter requests, atomic supply-demand matching, reservation/pickup/delivery transitions, reservation expiry and stock release, admin command map/manual override, basic route calculation, concurrency safety, and an end-to-end deployed demo. |
| **P1 - Important** | Amazon Location Service integration, English/Hindi multilingual UI, donation/demand heatmaps, basic volunteer workload balancing, realtime updates, and QR verification where already planned. |
| **P2 - Optional** | SageMaker demand prediction, advanced volunteer reliability scoring, advanced multi-stop optimization, and dynamic translation of user-generated content. P2 work starts only after P0 is stable and P1 time permits. |

### Routing Module Contract

- Keep matching and allocation independent of a particular provider: a small route provider interface should expose route calculation, matrix, and waypoint optimization.
- **Amazon Location Service** is the preferred backend for route calculation, distance/time, Route Matrix comparison across shelters/centres/volunteers, and multi-stop optimization where supported.
- Use geohash multi-cell queries plus Haversine filtering for nearby lookup and as the estimate fallback. Do not run full DynamoDB table scans.
- Route optimization must account for delivery urgency, distance/travel cost, volunteer/vehicle capacity, pickup feasibility, active workload, and current route feasibility.
- If Amazon Location setup exceeds the hackathon timebox, retain a provider fallback (for example an existing routing implementation) and label it clearly as an estimate. The allocation transaction must remain provider-independent.

### Critical Transaction and Identity Rules

- Inventory stock and reservations must use DynamoDB `TransactWriteItems` with conditional expressions. Matching recommendations are suggestions only and must revalidate through the final atomic reservation transaction.
- `available >= :quantity` and reservation uniqueness/idempotency checks prevent overselling and double claims. All retryable reservation operations accept an idempotency key and replay the same result.
- Keep inventory states distinct: `available`, `reserved`, `pickedUp`, and `delivered`.
- Preserve `totalReceived = available + reserved + pickedUp + delivered`.
- Cancelled shelter demand releases only `reserved`/unpicked quantities. Never automatically return `pickedUp` goods to `available`; picked-up goods require an explicit admin reallocation workflow.
- EventBridge Scheduler + Lambda is the stock-release mechanism. TTL may clean old records only.
- Trust only verified Cognito/JWT claims for user identity and role. Never use request-body `userId` or `role` for authorization.
- Use least-privilege IAM and preserve the audit history and manual override trail.
- Preserve concurrency and race-condition tests, including simultaneous claims, pickup-versus-expiry, idempotency replay, and shelter reduction after pickup.

---

## 3. Phase-Wise Build Plan

### Phase 0: Foundation, Contracts & Cloud Setup (Hours 0–6)
**Goal:** Everyone can run frontend + backend locally, hit a live `/health` endpoint, and read/write to `BlanketRun`.

| Track | Tasks | Deliverable |
| :--- | :--- | :--- |
| **Track A** | • Scaffold Vite + React + TypeScript + Tailwind + React Router.<br>• Create shared `apiClient` (base URL, Bearer token header, normalized error parser) and TypeScript types (`Role`, `ItemType`, `Donation`, `Request`, `Bundle`, `Reservation`).<br>• Build app shell + navigation stubs for `/login`, `/donor`, `/centre`, `/shelter`, `/volunteer`, `/admin`. | Running React shell with typed API client |
| **Track B** | • Scaffold stateless Node.js + Express + TypeScript modular monolith (`app.ts` for shared app, `server.ts` for local dev, `lambda.ts` exporting `handler = serverlessHttp(app)` for AWS Lambda).<br>• Ensure zero in-memory state across requests (no local file uploads, no in-memory session/rate-limit stores that break across Lambda invocations).<br>• Implement input validation helper (e.g., Zod), standard error handler (`400/401/403/404/409/422`), and Cognito/JWT auth plus RBAC middleware for all 5 roles. | Stateless Express + Lambda handler with `/api/v1/health` and RBAC guard |
| **Track C** | • Define API contract doc / OpenAPI or `docs/API_CONTRACTS.md` with Track B for matching, routes, and geospatial endpoints.<br>• Implement and unit-test geohash encoder, neighbor-cell expansion, and Haversine distance utility. | Locked API contracts + tested geo helper |
| **Track D** | • Initialize **AWS SAM (`template.yaml`)** or **Serverless Framework (`serverless.yml`)** defining:<br>  - `BlanketRun` DynamoDB table (`PK`, `SK`, `GSI1`, `GSI2`, `GSI3`)<br>  - Cognito user pool/roles or hosted UI configuration and least-privilege JWT authorizer settings<br>  - Private S3 bucket with narrow CORS for `FRONTEND_ORIGIN`<br>  - `ApiFunction` Lambda + API Gateway HTTP API (`ANY /api/v1/{proxy+}`) and WebSocket routes<br>  - Least-privilege IAM execution role for Lambda → DynamoDB, S3, Location, Scheduler, SQS/SNS, and WebSocket management where required<br>• Deploy initial dev stack (or `sam local`) and prepare Amplify Hosting configuration; create `.env.example`. | Live dev Lambda API Gateway URL, Cognito setup, DynamoDB table, private S3 bucket, `.env.example` |

**Phase 0 Exit Gate:**
- [x] React app shell, role navigation, typed API client, and local health integration.
- [x] Express/Lambda entry points, request validation, JWT verification, and role-based access control.
- [x] Shared API contract document and geohash helpers for adjacent cells and Haversine distance.
- [x] SAM and Amplify configuration, environment examples, local DynamoDB setup/check commands, and protected readiness endpoint.
- [ ] `BlanketRun` table + 3 GSIs exist and are reachable from both local `server.ts` and deployed `ApiFunction` Lambda.
- [ ] Frontend shell loads and successfully calls `GET /api/v1/health` on the API Gateway/Lambda URL (and locally).
- [ ] Auth token round-trip (`GET /api/v1/auth/me`) works for all 5 roles.

---

### Phase 1: Core Records — Intake, Inventory & Shelter Requests (Hours 6–18)
**Goal:** A donor can donate goods (with photo), a collection centre can verify them into stock + generate a QR bundle, and a shelter can post a supply request.

| Track | Tasks | Depends On |
| :--- | :--- | :--- |
| **Track A** | • **Login / Role Switcher** (demo quick-login or standard login).<br>• **Donor Portal (`/donor`):** Create donation form (`BLANKET`/`JACKET`, qty, condition, pickup/drop-off, coordinates) + photo upload via presigned S3 URL + `My Donations` status list.<br>• **Centre Portal (`/centre`):** Pending donations queue, Verify/Reject modal, live stock summary table (`available`, `reserved`, `pickedUp`, `delivered`), Bundle + QR display.<br>• **Shelter Portal (`/shelter`):** Submit request form (item type, qty, urgency) + open requests list. | Phase 0 APIs + Track D upload URL |
| **Track B** | • **`donations` module:** `POST /donations`, `GET /donations/my`, `GET /donations/:id`, `POST /donations/:id/verify`, `PATCH /donations/:id/status` with strict state-machine validation (`CREATED -> ... -> VERIFIED -> ADDED_TO_INVENTORY/REJECTED`).<br>• **`inventory` module:** `GET /centres`, `GET /centres/:id/inventory`, `POST /centres/:id/stock` (atomic `TransactWriteItems` updating `STOCK#<type>` + writing audit movement).<br>• **`shelters` module:** `POST /shelters`, `GET /shelters/:id`, `POST /shelters/:id/requests`, `GET /requests/open` (writing `GSI1PK = REQUEST#OPEN`), `PATCH /requests/:id`, `POST /requests/:id/cancel`.<br>• **`volunteers` module:** Profile + `PATCH /volunteers/status` (`AVAILABLE`/`OFFLINE`, updating `GSI3`). | Phase 0 DB + Auth |
| **Track C** | • Implement `GET /centres/nearby` and `GET /volunteers/nearby` using multi-cell `GSI2`/`GSI3` queries, deduplication, and Haversine radius filtering.<br>• Write unit tests for geohash boundary crossing and state transition validators. | Track B profile schemas + GSI2/GSI3 |
| **Track D** | • **S3 Upload Flow:** `POST /donations/upload-url` (validate MIME type, max size, ownership; generate unique S3 key; return short-lived presigned PUT URL).<br>• **Bundles & QR:** `POST /bundles`, `GET /centres/:id/bundles` generating opaque `qrTokenId` (no PII inside QR).<br>• **Seed Script v1:** Seed 3–4 centres, 3–4 shelters, 4–5 volunteers, and initial inventory so Track A & C can test immediately. | Phase 0 S3 + DB |

**Phase 1 Exit Gate:**
- [x] Donor, centre, and shelter portals are wired to the implemented APIs, with demo role login.
- [x] Donation create/list/detail and status transitions work through the backend. Verification and rejection are tested, including partial acceptance and atomic inventory updates.
- [x] Centre listing, inventory reads, audited stock additions, and volunteer availability updates are implemented and tested.
- [x] Demo intake, verification, stock updates, QR generation, and shelter request creation pass a smoke test.
- [ ] Donor creates donation with image → Centre verifies → `available` and `totalReceived` increment atomically + QR bundle is created.
- [x] Shelter creates a `CRITICAL` request → appears in `GET /requests/open` ordered by priority. Verified by backend integration tests.
- [x] `GET /centres/nearby` returns centres across geohash cell boundaries. Verified by backend integration tests.
- [x] Track C also covers volunteer proximity and availability, plus unit tests for geohash boundaries and donation state transitions.

Both builds and type checks and all 48 backend tests passed after the repository repair. Photo uploads, the automatic centre donation queue, QR bundles, and stock reductions are available in demo mode. Live Phase 1 acceptance still requires the upload and bundle endpoints and a backend seed script.

---

### Phase 2: Atomic Reservations, Volunteer Dispatch & Delivery Loop (Hours 18–30)
**Goal:** Complete the **first end-to-end logistics path** with strict concurrency safety.

| Track | Tasks | Depends On |
| :--- | :--- | :--- |
| **Track A** | • **Volunteer Portal (`/volunteer`):** Availability toggle + capacity display, eligible task list, "Claim / Reserve" button (sending `Idempotency-Key` header and handling `409 INSUFFICIENT_INVENTORY` gracefully), active task view with QR scanner / token input for pickup, and delivery completion form.<br>• **Shelter Receipt Confirmation:** UI for shelter operator to confirm actual received quantity (`delivered` vs partial/mismatch).<br>• Add `qrService` (QR rendering & camera/manual scan wrapper). | Track B reservation/delivery APIs + Track D QR scan |
| **Track B** | • **`reservations` module:** `POST /reservations` using DynamoDB `TransactWriteItems` (`available >= :q`, `attribute_not_exists(PK)`), `Idempotency-Key` store/replay, `POST /reservations/:id/confirm`, `POST /reservations/:id/cancel`.<br>• **`deliveries` module:** `POST /deliveries/:id/pickup` (conditional move `reserved -> pickedUp`, update bundle/volunteer custody) and `POST /deliveries/:id/complete` (record shelter-confirmed qty, move `pickedUp -> delivered`, handle partial delivery explicitly). | Phase 1 inventory & requests |
| **Track C** | • **Matching Engine v1 (`POST /matching/recommend`):** For an open request, find nearby centres with stock + eligible volunteers (`AVAILABLE`, sufficient capacity, within radius), compute normalized score:<br>  `0.35 * deliveryFeasibility + 0.30 * urgency + 0.20 * stockSuitability + 0.15 * volunteerSuitability`<br>• Return ranked recommendations with human-readable score breakdowns. | Track B inventory/requests + Phase 1 nearby queries |
| **Track D** | • **QR Pickup Verification:** Endpoint/hook resolving `qrTokenId` → validating assigned volunteer & reservation state → executing conditional pickup transaction → rejecting duplicate scans with `409`.<br>• **Reservation Expiry Lambda (`ExpiryFunction`):** Dedicated Lambda triggered every 1 min by **EventBridge Scheduler** finding `ACTIVE` reservations with `expiresAt <= now` and atomically setting `EXPIRED` + restoring `reserved -> available` (never relying on DynamoDB TTL for stock release). | Track B reservation schema + Phase 0 SAM/Serverless stack |

**Phase 2 Exit Gate (Milestone: First Full End-to-End Path):**
- [x] Chromium passed donation → verification → request → reservation → QR pickup → drop-off → partial and final shelter receipts in demo mode and against the local API.
- [x] Two simultaneous `POST /reservations` calls for the last stock succeeded once and returned `409` for the other on DynamoDB Local.
- [x] DynamoDB Local verified expiry releases stock once and duplicate QR pickup returns `409 ALREADY_SCANNED`. The SAM transform verified the one-minute schedule.

---

### Phase 3: Admin Command Map, Dispatch & Dynamic Reallocation (Hours 30–42)
**Goal:** Turn the Admin Map into an interactive operations command centre and handle changing shelter requirements mid-flight.

| Track | Tasks | Depends On |
| :--- | :--- | :--- |
| **Track A** | • **Admin Command Map (`/admin/map`):** Leaflet + OpenStreetMap.<br>  - Top KPI bar: available, reserved, in-transit, delivered, open requests, available volunteers.<br>  - Left panel: layer toggles & filters (centres, shelters, volunteers, deliveries, item type, urgency).<br>  - Right action drawer: click any marker → inspect stock/request → run "Get Recommendations" → Approve / Override assignment → Mark Emergency.<br>  - Render active route polylines on map. | Track B admin & dispatch APIs + Track C matching/routes |
| **Track B** | • **Dispatch & Overrides:** `POST /dispatch/assign`, `POST /dispatch/reassign`, `POST /admin/emergency`, `GET /admin/map-data` (filtering sensitive volunteer/beneficiary details).<br>• **Changing Requirements Flow:** Enhance `PATCH /requests/:id` so reducing/cancelling a request recalculates outstanding demand, releases **unpicked** reservations atomically, keeps **picked-up** goods in volunteer custody, and flags them for admin reallocation.<br>• Audit log records for every manual override & inventory adjustment. | Phase 2 reservations & deliveries |
| **Track C** | • **P0/P1 Route Optimization (`POST /routes/optimize`):** Add a replaceable route provider interface. Use Amazon Location Service for route calculation/distance/time, Route Matrix comparison, and waypoint optimization where supported; use the existing routing implementation or geohash/Haversine fallback if Location setup is too slow. Render provider attribution and label estimates when geometry is unavailable.<br>• **P1 Split Allocation:** Allow matching engine to split a large shelter request across 2+ centres (e.g., Centre A: 20, Centre B: 15) and re-score mid-flight reallocation for picked-up goods. | Phase 2 matching v1 |
| **Track D** | • **Automated Concurrency & Integration Tests:**<br>  - Simultaneous claims race test (`sum(claimed) <= initial available`)<br>  - Pickup vs expiry race test<br>  - Idempotency key replay test<br>  - Shelter reduction after pickup test<br>  - RBAC negative tests (donor calling verify, volunteer calling admin assign). | Phase 2 & 3 backend endpoints |

**Phase 3 Exit Gate:**
- [x] Chromium verified critical shelter selection, ranked matches, an estimated route preview, and dispatch approval against the local API.
- [x] DynamoDB Local verified atomic release of unpicked stock on demand reduction. The admin map redirected the entire remaining picked-up load while preserving the volunteer and custody counts.
- [x] Focused concurrency, RBAC, demand-change, and route fallback checks passed.

---

### Phase 4: Real-Time Updates, Analytics & Demand Heuristic (Hours 42–54)
**Goal:** Live multi-screen updates without refreshing, operational metrics, and rule-based stockout alerts.

| Track | Tasks | Depends On |
| :--- | :--- | :--- |
| **Track A** | • Integrate `realtimeClient` (API Gateway WebSocket client) with automatic reconnect + REST state re-fetch on reconnect.<br>• Wire live updates (`inventory.updated`, `request.created`, `request.updated`, `delivery.assigned`, `delivery.status`, `emergency.created`) into Admin Map, Centre, Shelter, and Volunteer views.<br>• Build `/admin/analytics` and shortage/delay alert banner.<br>• **P1 Multilingual UI:** Add `i18next` + `react-i18next`, English and Hindi locale JSON, and a persisted language selector across every role view. Translate navigation, buttons, forms, status labels, validation/HTTP errors, and essential user-facing content.<br>• **P1 Heatmap:** Add separate supply and demand Leaflet/MapLibre heatmap layers to the Admin Map with a supply/demand switch. Render only aggregated, anonymized geohash buckets. | Track D Realtime + Track B analytics/heatmap |
| **Track B** | • **`analytics` module (`GET /admin/analytics`):** Total received, stock state breakdown, open vs fulfilled requests, median request-to-allocation time, median pickup-to-delivery time, completion rate, unfulfilled demand by item type.<br>• Ensure every state-changing service calls `realtime.emit(...)` **only after** DynamoDB commit succeeds (never before).<br>• **P1 Heatmap API:** Maintain lightweight supply/demand aggregate items keyed by geohash and region, or query existing location indexes. Expose separate admin-only supply/demand payloads; no donor PII or full-location scan. Update aggregates only after committed inventory/request changes. | Phase 3 workflows |
| **Track C** | • **Rule-Based Demand Intelligence:** Compute `estimatedDaysRemaining = currentUsableInventory / max(averageDailyConsumption, epsilon)` + urgency bands (`CRITICAL`, `HIGH`, `NORMAL`) factoring in incoming confirmed deliveries.<br>• **P1 Heatmap aggregation:** Use geohash buckets and location-based grouping for supply concentration and open-demand concentration; never scan the full table.<br>• **P1 Basic workload balancing:** Consider active assignments and volunteer capacity in matching, with deterministic and transparent tie-break rules. | Track B inventory & history |
| **Track D** | • **`realtime` module (API Gateway WebSocket):** Implement `$connect` (verify Cognito/JWT, store `CONNECTION#<connId>` with room keys in DynamoDB), `$disconnect`, and `realtime.emit(...)` using `ApiGatewayManagementApiClient` (`PostToConnection`, cleaning up `410 Gone` stale connections).<br>• Authorize rooms (`admins`, `centre:<centreId>`, `shelter:<shelterId>`, `volunteer:<volunteerId>`) server-side, never broadcast exact volunteer coords to non-dispatchers, and include `eventId` + `timestamp/version`.<br>• Use DynamoDB Streams + EventBridge to trigger useful heatmap/notification refresh work; keep processing idempotent and off the P0 request path. | Phase 0 Auth & Infra |

**Phase 4 Exit Gate:**
- [ ] Open Admin Map + Volunteer + Shelter in 3 separate browser tabs: actions in one tab update the other two live within <1s.
- [ ] Disconnecting and reconnecting a client socket re-syncs authoritative state from REST.
- [ ] Analytics page matches actual DB totals (`reserved` is never counted as `delivered`).
- [ ] P1 multilingual acceptance: English and Hindi locale files load in every role view; navigation, buttons, forms, status labels, and an API validation/error response are translated; language selection persists across refresh and role navigation.
- [ ] P1 heatmap acceptance: supply and demand render as two separate switchable layers with geohash-aggregated data; relevant inventory/request events refresh the relevant layer; no individual donor or exact volunteer location is exposed. Data is returned only to authorized admins.

**Phase 4 verification status:** The frontend production build, backend typecheck, and all 104 backend tests passed, including the DynamoDB Local suite. Local tests cover analytics stock accounting and admin heatmap refresh events. The SAM template parsed locally. The five exit gates still require browser acceptance against the updated stack, including a full language coverage pass.

---

### Phase 5: Integration, Deployment & Demo Seeding (Hours 54–64)
**Goal:** Everything runs on the deployed URLs with realistic demo data and zero critical bugs.

| Track | Tasks |
| :--- | :--- |
| **Track A** | • Deploy the frontend through AWS Amplify Hosting and switch `VITE_API_BASE_URL` and WebSocket URL to deployed API Gateway endpoints.<br>• Verify Cognito redirects, CORS, S3 image uploads, Leaflet/MapLibre tile loading, multilingual switching, heatmap permissions/layers, and mobile/tablet responsiveness (especially Volunteer QR scan view). |
| **Track B** | • Add structured JSON logging with Lambda `awsRequestId` / request IDs, health check verification, and API Gateway throttling / DynamoDB-backed rate limiting (never in-memory rate limits on Lambda).<br>• Optimize Lambda bundle size (`esbuild` / tree-shaking) to keep cold starts low; verify all IAM policies are least-privilege and no secrets exist in Git or frontend bundles. |
| **Track C** | • Stress-test matching + Amazon Location/route-provider fallback under realistic demo coordinates within Lambda timeout budgets (keep route calls time-bounded with Haversine fallback).<br>• Tune scoring weights so the demo scenario produces clean, intuitive top recommendations. |
| **Track D** | • **Deploy:** Frontend through AWS Amplify Hosting, Backend REST API (`ApiFunction` Lambda behind API Gateway HTTP API), WebSocket API/Lambdas, `ExpiryFunction` Lambda (EventBridge Scheduler), and required S3/DynamoDB/Cognito resources via SAM or the existing framework.<br>• Configure Lambda memory/timeouts (e.g., 512MB / 15s for API, 256MB / 30s for Expiry), least-privilege IAM, SQS dead-letter queues where used, SNS only for useful alerts, and CloudWatch logs/alarms/retention.<br>• **Demo Seed Script:** Create a one-command reset + seed script specifically prepped for the 5-scene demo script.<br>• Run full E2E test suite against the deployed environment. |

**Phase 5 Exit Gate:**
- [ ] Complete 10-step E2E scenario passes on the **deployed** environment.
- [ ] Demo reset/seed script restores a clean starting state in <10 seconds.

---

### Phase 6: Polish, Rehearsal & Judging Prep (Hours 64–72)
**Goal:** Bulletproof presentation and Definition-of-Done sign-off.

- **All Tracks:**
  - Freeze new features at **Hour 64**—only bug fixes, UI clarity, and demo reliability from here on.
  - P2 enhancements are not implemented unless P0 and P1 exit gates are already stable:
    - **Optional SageMaker:** use Amazon SageMaker AI only if sufficient historical consumption/inventory/request data is available; predict shelter demand and improve urgency/replenishment recommendations. Keep rule-based estimates as the mandatory fallback and ensure the demo works when SageMaker is unavailable. Do not spend core time training or tuning a complex model.
    - **Optional advanced volunteer intelligence:** add workload, capacity, distance, active assignment, and available reliability/fair-distribution signals to a transparent rule-based ranking. No complex ML or opaque scoring.
  - Ensure conflict/error states (like the two-volunteer race condition) render crisp, judge-readable alerts rather than raw stack traces.
  - Verify privacy rules: no beneficiary names or raw volunteer home/exact coords on public views.
  - Run through the **5-Scene Winning Demo Script** (`IMPLEMENTATION.md` §22) at least 3 times with role tabs pre-logged-in:
    1. **Donation enters:** Donor submits 30 blankets → Centre verifies → QR bundle created, stock updates live.
    2. **Shelter needs help:** Shelter requests 50 blankets + 20 jackets → Admin map highlights shortage.
    3. **Matching & claim protection:** Engine recommends centre + volunteer → Two volunteers race to reserve the same stock → one succeeds, one sees clean `409 Conflict` protection.
    4. **Requirements change:** Shelter reduces need → Engine recalculates & proposes reallocation for unpicked goods → Admin approves override.
    5. **Delivery proof:** Volunteer scans pickup QR → Delivers → Shelter confirms receipt → Admin analytics & map update live.
  - Record a short backup screen-capture video of the deployed flow in case venue Wi-Fi drops.

---

## 4. Critical Integration Handoffs (Avoid Blocking Each Other)

| Producer → Consumer | Contract to Deliver Early | Temporary Unblock Strategy |
| :--- | :--- | :--- |
| **Track D → Track B & C** | DynamoDB `BlanketRun` table + `GSI1/2/3` | Track B/C use local DynamoDB or JSON repository interface behind service layer until AWS table is live |
| **Track B → Track A** | `/api/v1` JSON schemas & error codes | Track A builds UI against typed mock service adapters matching Phase 0 contracts, then flips `USE_MOCK=false` |
| **Track D → Track A** | Presigned S3 upload + QR token format | Track A builds upload & QR components using a mock URL/token string first |
| **Track C → Track A & B** | `POST /matching/recommend` & `POST /routes/optimize` response DTOs | Return deterministic top-2 mocked candidates until scoring + Amazon Location (or fallback routing) are wired |

---

## 5. Sync Cadence

- **Hour 0 (30 min):** Lock Section 2 decisions + API contracts.
- **Every 6 hours (10 min standup):** Report blockers, merge working feature branches to `main`/`develop`, verify the latest exit gate.
- **Rule for Git:** Keep business logic in `backend/src/modules/<name>/` and Lambda entrypoints thin (`lambda.ts`, `lambdas/*`). Never push secrets or `.env` files. Open small PRs per phase milestone so integration doesn't pile up at Hour 54.

---

## 6. Scope Cut & Fallback Rules (If Running Behind or <72h)

If time gets tight, **cut from the bottom up**—never cut correctness:

1. **Cut First (Optional / Nice-to-Have):**
   - SageMaker demand prediction (keep the mandatory rule-based `estimatedDaysRemaining` formula).
   - Advanced multi-stop optimization, reliability scoring, dynamic translation, and complex ML.
   - Advanced 2-opt/waypoint refinement (keep nearest-neighbour + Amazon Location or geohash/Haversine fallback).
   - SNS/FCM-style push/SMS notifications (in-app API Gateway WebSocket alerts cover the demo completely).
   - P1 heatmap or multilingual polish if P0 acceptance gates are at risk; never cut their P0 core role workflows or transaction correctness.
   - Split multi-centre allocation (only build if single-centre matching is already solid).
2. **Simplify if Needed (Keep Behavior):**
   - **Cognito → Verified JWT:** If Cognito setup stalls >1 hour, use standard signed JWT auth with bcrypt + RBAC middleware inside your Lambda authorizer/middleware.
   - **WebSocket Lambdas → 5s Smart Polling + `realtime` Interface:** If API Gateway WebSocket wiring stalls late in the hackathon, keep the REST API + Expiry Worker on **AWS Lambda** and temporarily back `realtime` with short-interval polling on active views so the live demo never flakes.
   - **Camera QR Scanner → QR Display + One-Click/Paste Token Scan:** Generate real scannable QR codes, and provide both camera scan *and* a "Simulate/Paste QR Token" input for reliable live laptop demos.
3. **NEVER Cut (Judge & Correctness Core):**
   - Conditional `TransactWriteItems` preventing double-claims (`available >= :q`).
   - Explicit state separation (`available` vs `reserved` vs `pickedUp` vs `delivered`).
   - Actionable Leaflet Admin Map with matching recommendations + admin approve/override.
   - Reallocation / adjustment flow when a shelter changes its request.

---

## 7. Final Definition of Done Checklist

- [ ] **P0:** All 5 user roles (`Donor`, `Centre Operator`, `Shelter Operator`, `Volunteer`, `Admin`) complete their core workflows.
- [ ] **P0:** Donation verification updates inventory atomically and creates a QR bundle.
- [x] **P0:** Shelters can create, update, and cancel requests. Verified by backend integration tests.
- [ ] **P0:** Concurrent reservation claims cannot oversell stock (`409` returned cleanly).
- [ ] **P0:** Expired reservations release stock at most once.
- [ ] **P0:** Pickup (`pickedUp`) and delivery (`delivered`) are separate verified transitions.
- [ ] **P0:** Admin map displays live operational entities, basic routes, and match recommendations.
- [ ] **P0:** Admin can approve or override recommendations with an audit trail.
- [ ] **P0:** Complete 5-scene donor-to-shelter scenario works on the deployed URL with seeded demo data.
- [ ] **P1 (if MVP is stable):** English/Hindi multilingual UI passes the role-wide acceptance criteria.
- [ ] **P1 (if MVP is stable):** Separate aggregated supply/demand heatmap layers work for authorized admins.
- [ ] **P1 (if MVP is stable):** Amazon Location route and matrix integration is available or a clearly labeled fallback route estimate is used.
- [ ] **P1 (if MVP is stable):** Basic workload balancing does not overload already-assigned volunteers.
- [ ] **P2:** Optional enhancements are explicitly timeboxed and have no effect on P0 correctness or demo fallback behavior.

## 8. Architectural Decisions Still Requiring Team Approval

- Confirm Cognito roles/groups and whether Cognito Hosted UI or the Cognito SDK is the preferred sign-in flow.
- Confirm AWS region and whether AWS Amplify Hosting is available and ready for the demo before the team depends on it.
- Confirm whether AWS SAM or Serverless Framework is the deployment framework of record.
- Confirm Amazon Location Service region availability, map/route pricing or account limits, and whether API keys/credentials can be provisioned in time.
- Confirm whether route matrix and waypoint optimization will be exercised in the demo or whether basic route calculation plus the existing fallback is sufficient.
- Confirm the single-table geohash keys and the lightweight DynamoDB aggregation records used for the heatmap.
- Confirm that API Gateway WebSocket remains the realtime transport and that no persistent Socket.IO host is needed.
