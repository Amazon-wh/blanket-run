# BlanketRun AWS Cloud Setup

## 1. Architecture Overview

- **Frontend:** React + TypeScript + Vite (`frontend/`) calling API Gateway HTTPS endpoints and uploading images directly to S3 via presigned PUT URLs.
- **API & Compute:** Amazon API Gateway HTTP API (`HttpApi`) with a Cognito JWT default authorizer invoking AWS Lambda (`ApiFunction`, `nodejs22.x`, `arm64`, Express via `serverless-http`).
- **Scheduled Maintenance:** EventBridge Scheduler invoking `ExpiryFunction` every 1 minute to release expired reservations.
- **WebSockets:** API Gateway WebSocket API invoking `WebSocketFunction` (placeholder until Phase 4 JWT auth is added).
- **Database:** Amazon DynamoDB single table (`BlanketRun`, `PAY_PER_REQUEST`, GSIs `GSI1`, `GSI2`, `GSI3`, TTL on `ttl`).
- **Storage:** Amazon S3 private upload bucket with AES-256 SSE, Block Public Access, HTTPS-only bucket policy, and tag-based lifecycle cleanup for abandoned `pending` uploads.
- **Auth:** Amazon Cognito User Pool with email username, groups (`ADMIN`, `CENTRE_OPERATOR`, `DONOR`, `VOLUNTEER`, `SHELTER_OPERATOR`), and mutable `custom:centerId` attribute.

## 2. Existing Deployed Resources (`blanket-run-phase0-dev`, `ap-south-1`)

Verified via CloudFormation `describe-stacks`:

| Resource | Identifier |
| --- | --- |
| CloudFormation Stack | `blanket-run-phase0-dev` |
| Region | `ap-south-1` |
| DynamoDB Table | `BlanketRun` |
| Cognito User Pool | `ap-south-1_yVJ3IZL6h` |
| Cognito App Client | `6snqpokmcj871ft4f74s3k9fui` |
| HTTP API Base URL | `https://8xxmp313pd.execute-api.ap-south-1.amazonaws.com/api/v1` |
| WebSocket URL | `wss://bb1ic47i0h.execute-api.ap-south-1.amazonaws.com/dev` |
| S3 Upload Bucket | `blanket-run-phase0-dev-uploadbucket-pw2au7qwdkp9` |
| API Lambda | `blanket-run-phase0-dev-ApiFunction-ILivqZCIoNzQ` |
| WebSocket Lambda | `blanket-run-phase0-dev-WebSocketFunction-LuC0OrMLLMYV` |

## 3. Required Environment Variables

### Backend (`backend/src/config/env.ts`)

| Variable | Notes |
| --- | --- |
| `NODE_ENV` | `production` in Lambda; `development` locally. |
| `AWS_REGION` | `ap-south-1` (set automatically by Lambda). |
| `DYNAMODB_TABLE` | `BlanketRun` (alias `TABLE_NAME` is also accepted). |
| `UPLOAD_BUCKET` | S3 bucket name for donation photos. |
| `COGNITO_USER_POOL_ID` | Cognito User Pool ID (alias `USER_POOL_ID` is also accepted). |
| `COGNITO_CLIENT_ID` | Cognito App Client ID (alias `USER_POOL_CLIENT_ID` is also accepted). |
| `FRONTEND_ORIGIN` | Allowed CORS origin(s), comma-separated. No `*` in production. |
| `DYNAMODB_ENDPOINT` | Local development only (omit in AWS/Lambda). |

> Avoid `DYNAMODB_TABLE_NAME` or `FRONTEND_ORIGINS` in `backend/.env` — `env.ts` does not read those names.

### Frontend (`frontend/.env`)

The frontend connects to the shared `us-east-1` backend deployment (also configured in Amplify Gen 3 app `blanket--run` for `preview` and `production`):

```dotenv
VITE_API_BASE_URL=https://eag02e5xhi.execute-api.us-east-1.amazonaws.com/api/v1
VITE_WS_URL=wss://awxmokme86.execute-api.us-east-1.amazonaws.com/dev
VITE_COGNITO_USER_POOL_ID=us-east-1_Ko9Cr3qCY
VITE_COGNITO_CLIENT_ID=rrmslmnqn8mjb2tbsrd5ec8ua
```

Never place AWS access keys, secret keys, or session tokens in frontend environment variables.

## 4. Cognito Authentication & Authorization Flow

1. Frontend signs in using `amazon-cognito-identity-js` (`USER_SRP_AUTH`) with `localStorageAdapter` so the refresh token survives reloads.
2. API requests include `Authorization: Bearer <idToken>`.
3. On HTTP `401`, `apiClient` invokes `getValidCognitoIdToken()` once to refresh the ID token using the Cognito refresh token and retries the request once.
4. API Gateway validates JWT issuer and audience (`CognitoJwt` authorizer) on `ANY /api/v1/{proxy+}`.
5. Backend middleware (`authenticate` + `CognitoTokenVerifier`) verifies JWT signature via remote JWKS, `iss`, `alg`, `exp`, `token_use`, `aud`/`client_id`, `sub`, and role claims (`cognito:groups` / `custom:role`).
6. Route-level `authorize(...)` and service-level ownership/centre checks enforce RBAC (e.g. donor ownership of donations/S3 keys, strict centre operator `user.centerId` or `centre.operatorUserIds` checks, shelter ownership, volunteer task ownership).
7. Logout calls `signOutCognito()` and clears stored tokens and demo state.

## 5. DynamoDB Access Patterns

Single-table design on `BlanketRun` with no runtime table scans (`DynamoRepository` intentionally omits `Scan`):

- `USER#<id>` / `PROFILE`
- `CENTER#<id>` / `PROFILE`, `STOCK#<itemType>`, `MOVEMENT#<ts>#<id>`, `STOCK_SOURCE#...`
- `DONATION#<id>` / `META`, `EVENT#<ts>#<id>`
- `BUNDLE#<id>` / `META` (with `GSI1` for centre listing)
- `QRTOKEN#<tokenId>` / `META` (immutable pointer to bundle)
- `SHELTER#<id>` / `PROFILE`, `REQUEST#<id>` (with `REQUEST#<id>` / `META` lookup)
- `VOLUNTEER#<id>` / `PROFILE`, `TASK#<id>`, `ACTIVE_DELIVERY`
- `RESERVATION#<id>` / `META` (with `GSI1PK = RESERVATION#DUE` for `ExpiryFunction`)
- `DELIVERY#<id>` / `META`

## 6. S3 Donation Photo Upload Flow

1. Authenticated `DONOR` calls `POST /api/v1/donations/upload-url` with MIME type (`image/jpeg`, `image/png`, `image/webp`) and file size (1 byte–10 MB).
2. Backend generates a unique key `donations/<userId>/<uuid>.<ext>` and a short-lived presigned PUT URL signed with:
   - `Content-Type`
   - `x-amz-tagging: upload-status=pending`
   - `If-None-Match: *` (prevents overwriting an existing key via a still-valid presigned URL)
3. Frontend uploads directly to S3 with `PUT` and the returned `requiredHeaders`.
4. When `POST /api/v1/donations` runs, backend validates that every `objectKey` starts with `donations/<userId>/`, marks objects `upload-status=attached`, and rolls tags back to `pending` if any tagging step or DynamoDB write fails.
5. `UploadBucket` stays completely private; lifecycle rule `ExpirePendingUploads` deletes only objects under `donations/` still tagged `upload-status=pending` after 7 days.

## 7. Lambda IAM Permissions & Session Independence

- **Deployed runtime:** `ApiFunction` and `ExpiryFunction` use IAM execution roles generated by CloudFormation plus AWS's standard credential provider chain. They **never** depend on a developer's local `aws login` session.
- **Local development:** Developers use `aws login` (or DynamoDB Local via `DYNAMODB_ENDPOINT`) on their machine. When that CLI session expires, only local CLI/local-to-AWS commands stop working; the deployed API Gateway, Lambda, DynamoDB, S3, and Cognito stack keeps operating normally.
- **Scoped IAM policies:**
  - `ApiFunctionRole`: `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `ConditionCheckItem`, `DeleteItem`, `TransactWriteItems` on `BlanketRun`; `dynamodb:Query` on `BlanketRun` and `GSI1`–`GSI3`; `s3:PutObject`, `GetObject`, `PutObjectTagging`, `GetObjectTagging` on `${UploadBucket.Arn}/*`; `geo-routes:*` on the default provider; `AWSLambdaBasicExecutionRole` for CloudWatch Logs.
  - `ExpiryFunctionRole`: `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `ConditionCheckItem`, `DeleteItem`, `TransactWriteItems` on `BlanketRun`; `dynamodb:Query` on `GSI1`; `AWSLambdaBasicExecutionRole`.

## 8. Deployment Prerequisites & Verification

Before deploying updates to `blanket-run-phase0-dev`:

1. Confirm stack name (`blanket-run-phase0-dev`) and region (`ap-south-1`).
2. Confirm `FrontendOrigin` matches the frontend URL.
3. Run `sam validate --lint --template-file infrastructure/template.yaml` and `sam build --template-file infrastructure/template.yaml`.
4. Run `sam deploy --no-execute-changeset` first to inspect the CloudFormation change set and verify no stateful resources (`Table`, `UploadBucket`, `UserPool`, `UserPoolClient`) show `Replacement: True`.
5. After deployment, provision dev users with `infrastructure/scripts/create-users.sh` (requires `custom:centerId` in the UserPool schema).

### Common Troubleshooting

- **`401 Unauthorized` on API calls:** Check Cognito `USER_POOL_ID`/`USER_POOL_CLIENT_ID`, clock skew, token expiration, and that the user belongs to exactly one valid Cognito group.
- **CORS error on `PUT /volunteers/profile`:** Ensure deployed `HttpApi` `CorsConfiguration.AllowMethods` includes `PUT`.
- **CORS error on S3 presigned `PUT`:** Ensure deployed `UploadBucket` CORS `AllowedHeaders` includes `content-type`, `x-amz-tagging`, and `if-none-match`.
- **`AccessDenied` on `PutObjectTagging`:** Ensure deployed `ApiFunction` role policy includes `s3:PutObjectTagging` and `s3:GetObjectTagging`.
- **`create-users.sh` fails on `custom:centerId`:** Confirm you are targeting `ap-south-1_yVJ3IZL6h` (which already has `custom:centerId` deployed) and redeploy `template.yaml` only if pointing at a new User Pool.
- **`/api/v1/health` returns `{"service":"blanket-run-api",...}`:** Confirm the API URL points to the updated `blanket-run-phase0-dev` stack (`ApiFunction` now returns `{"success":true,"service":"blanket-run-backend","status":"healthy",...}`).
