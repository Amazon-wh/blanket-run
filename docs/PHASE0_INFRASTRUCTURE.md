# Track D Phase 0: AWS Infrastructure

## Scope and status

`infrastructure/template.yaml` defines the Phase 0 development stack:

- DynamoDB single table `BlanketRun`, on-demand billing, three GSIs, and TTL cleanup.
- A private S3 bucket with public access blocked and frontend-origin CORS.
- Cognito user pool, public app client, and five role groups.
- API Gateway HTTP API with a Cognito JWT authorizer, a public health route, and a protected API proxy route.
- API Gateway WebSocket API with `$connect`, `$disconnect`, and `$default` routes.
- Node.js 22 Lambda handlers, least-privilege data access, and Amazon Location Routes access.
- DynamoDB write/transaction actions are scoped to the table; `Query` is scoped to the table and exactly GSI1-GSI3. Location Routes uses the documented `geo-routes` actions and `provider/default` resource.
- Lambda logs are available in CloudWatch using the SAM-generated execution role; explicit log retention and alarms are not configured.

The development stack `blanket-run-phase0-dev` is deployed in `ap-south-1`; CloudFormation reports `CREATE_COMPLETE`. Live API health, Cognito role sign-in, frontend-to-deployed-API health, and deployed Lambda DynamoDB access have not yet been verified. The backend implements public liveness at `GET /api/v1/health`, protected Cognito identity at `GET /api/v1/auth/me`, and protected readiness at `GET /api/v1/health/ready`. Readiness checks base-table reads, queries GSI1-GSI3, and exercises a short-lived conditional DynamoDB transaction that removes its probe item (TTL is a cleanup fallback). Other application routes are not implemented. The WebSocket handler remains a deliberate placeholder that rejects `$connect` with `401`; authentication, connection storage, and broadcasts are deferred.

The SAM HTTP API integration uses payload format 2.0, which provides the `rawPath` and `requestContext.http.method` fields used by the health handler. The API URLs use CloudFormation's `AWS::URLSuffix` so outputs follow the selected AWS partition.

## Runtime and dependencies

Use the latest Node.js 22 LTS patch (currently `22.24.0`), matching the template's `nodejs22.x` Lambda runtime. Node 22.18 and later can execute erasable TypeScript directly; the health server and existing `.ts` tests use only erasable TypeScript syntax.

On Apple silicon, install the official Node.js 22.24.0 archive under your
home directory and select it for the current terminal:

```sh
mkdir -p "$HOME/.local/lib"
curl --fail --location https://nodejs.org/dist/v22.24.0/node-v22.24.0-darwin-arm64.tar.xz \
  --output /tmp/node-v22.24.0-darwin-arm64.tar.xz
tar -xJf /tmp/node-v22.24.0-darwin-arm64.tar.xz -C "$HOME/.local/lib"
export PATH="$HOME/.local/lib/node-v22.24.0-darwin-arm64/bin:$PATH"
node --version
npm --version
```

For Intel macOS, use `node-v22.24.0-darwin-x64.tar.xz` and its matching
directory name instead. Confirm that Node reports `v22.24.0` and npm
starts successfully before proceeding.

Install the exact locked project dependencies:

```sh
npm ci --prefix backend
npm ci --prefix frontend
```

## Local health check

The local server and Lambda use the same Express app in `backend/src/app.ts`;
the Lambda adapter in `backend/src/lambda.ts` uses the SAM-built CommonJS
bundle so `serverless-http` can call Node's built-in modules.

Start a local DynamoDB instance with Docker:

```sh
docker run --rm --name blanket-run-dynamodb \
  -p 127.0.0.1:8000:8000 amazon/dynamodb-local:latest \
  -jar DynamoDBLocal.jar -sharedDb -inMemory
```

In another terminal, copy the backend environment file, then create and check
the local table. Each command explicitly targets the fixed local endpoint:

```sh
cp backend/.env.example backend/.env
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev:db:setup
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev:db:check
```

The setup, check, and local server refuse to start unless
`DYNAMODB_ENDPOINT` is exactly `http://localhost:8000`. This prevents a local
command from falling back to AWS credentials or targeting another endpoint.
For the deployed Lambda, leave `DYNAMODB_ENDPOINT` unset; the SDK uses the
Lambda role and `DYNAMODB_TABLE` supplied by SAM.

In the first terminal, from the repository root:

```sh
DYNAMODB_ENDPOINT=http://localhost:8000 DYNAMODB_TABLE=BlanketRun npm --prefix backend run dev
```

In a second terminal:

```sh
cp frontend/.env.example frontend/.env.local
npm --prefix frontend run dev
```

Verify the API directly:

```sh
curl --fail-with-body http://localhost:4000/api/v1/health
```

The response is HTTP `200` with `status`, `service`, and an ISO-8601 `timestamp`. The frontend's existing `apiClient.checkHealth()` calls the same `/health` path relative to `VITE_API_BASE_URL`, whose default is `http://localhost:4000/api/v1`.

The backend loads `backend/.env` using Node's built-in env-file support.
`GET /api/v1/auth/me` verifies a Cognito ID token locally using the
configured pool and client, and uses API Gateway's verified JWT claims
when invoked in Lambda.
The frontend Cognito sign-in uses SRP; its token is then checked by `/auth/me`.
Demo role switching remains UI-only and is not an authenticated session. Never
put AWS credentials, Cognito passwords, or tokens in either `.env` file.

### Environment variables

| Variable | Location | Phase 0 use |
| :--- | :--- | :--- |
| `PORT` | Backend | Local health server port; defaults to `4000`. |
| `FRONTEND_ORIGIN` | Backend/SAM | Local CORS origin and the template's HTTP API/S3 CORS origin. |
| `AWS_REGION` | Backend example/CLI | Selects the AWS deployment and verification region; Lambda also supplies its region automatically. |
| `DYNAMODB_TABLE` | Backend example/Lambda | Used by the protected readiness check; set by SAM. |
| `UPLOAD_BUCKET` | Backend example/Lambda | Set by SAM for the future S3 integration; not read by the health placeholder. |
| `USER_POOL_ID`, `USER_POOL_CLIENT_ID` | Backend example/Lambda | Set by SAM and used to verify local Cognito ID tokens. |
| `DYNAMODB_ENDPOINT` | Backend local `.env` | Required locally; setup, check, and server require exactly `http://localhost:8000`. Omit in Lambda. |
| `VITE_API_BASE_URL` | Frontend | Used by `apiClient`; defaults to `http://localhost:4000/api/v1`. |
| `VITE_WS_URL` | Frontend | Reserved for later realtime/WebSocket work. |
| `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` | Frontend | Required by Cognito SRP sign-in; use the stack outputs. |

## Checks

Run these from the repository root after fixing Node and installing dependencies:

```sh
npm --prefix backend test
npm --prefix backend run typecheck
npm --prefix frontend run build
bash -n infrastructure/scripts/create-users.sh
```

`npm --prefix backend run dev:db:setup` creates only the local DynamoDB table
and its three GSIs. Both local database commands require the exact endpoint
`http://localhost:8000`; `dev:db:check` checks the table, queries each GSI,
and verifies transactional write/delete access.

Install the AWS CLI on macOS if needed (official universal installer):

```sh
curl --fail --location https://awscli.amazonaws.com/AWSCLIV2.pkg \
  --output /tmp/AWSCLIV2.pkg
sudo -A installer -pkg /tmp/AWSCLIV2.pkg -target /
aws --version
```

Install SAM CLI with the architecture-specific macOS package from the [AWS SAM CLI installation guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html). Choose one download command:

```sh
# Intel
curl -L -o /tmp/aws-sam-cli.pkg https://github.com/aws/aws-sam-cli/releases/latest/download/aws-sam-cli-macos-x86_64.pkg

# Apple silicon (use this instead of the Intel download above)
curl -L -o /tmp/aws-sam-cli.pkg https://github.com/aws/aws-sam-cli/releases/latest/download/aws-sam-cli-macos-arm64.pkg

sudo -A installer -pkg /tmp/aws-sam-cli.pkg -target /
sam --version
```

The SAM template bundles Node.js Lambda functions as CommonJS because
`serverless-http` uses Node built-in `require()` calls. Keep `esbuild` in
the backend dependencies so clean SAM builds can find it.

CloudFormation linting is optional:

```sh
brew install pipx
pipx ensurepath
pipx install cfn-lint
```

Then validate and build without deploying:

```sh
sam validate --lint --template-file infrastructure/template.yaml
cfn-lint infrastructure/template.yaml
sam build --template-file infrastructure/template.yaml
```

## Development stack deployment

Deployment creates billable AWS resources. The development stack `blanket-run-phase0-dev` is already deployed in `ap-south-1`; verify account, region, and stack status before any update or redeployment. Use an AWS SSO profile or another approved credential provider; never put access keys in source files or command arguments.

Use the configured `blanket-run` AWS SSO profile. If its cached session has
expired, refresh it, then verify the identity and region before deploying:

```sh
aws sso login --profile blanket-run

export AWS_PROFILE=blanket-run
export AWS_REGION=ap-south-1
export FRONTEND_ORIGIN=http://localhost:5173
export STACK_NAME=blanket-run-phase0-dev

aws sts get-caller-identity --profile "$AWS_PROFILE" --region "$AWS_REGION"
```

For an Amplify-hosted frontend, set `FRONTEND_ORIGIN` to its exact HTTPS origin instead of localhost. The template's only parameter is `FrontendOrigin`; `--region`, `--stack-name`, and the AWS profile are supplied to SAM.

Install, validate, and build before deployment:

```sh
npm ci --prefix backend
npm ci --prefix frontend
sam validate --lint --template-file infrastructure/template.yaml
sam build --template-file infrastructure/template.yaml
```

When you are ready and have confirmed the account, region, stack name, and costs, deploy interactively:

```sh
sam deploy \
  --guided \
  --template-file .aws-sam/build/template.yaml \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE" \
  --capabilities CAPABILITY_IAM \
  --resolve-s3 \
  --parameter-overrides "FrontendOrigin=$FRONTEND_ORIGIN"
```

SAM will prompt for deployment options and whether to save them in `samconfig.toml`. Review the prompts carefully; do not approve a different account or region by mistake.

## Verify deployed resources

Show stack outputs:

```sh
aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE" \
  --query 'Stacks[0].Outputs' \
  --output table
```

Read the API URL output and call the public health route:

```sh
API_BASE_URL="$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiBaseUrl'].OutputValue | [0]" \
  --output text)"

curl --fail-with-body "$API_BASE_URL/health"
```

`GET "$API_BASE_URL/health/ready"` and `GET "$API_BASE_URL/auth/me"` require a
Cognito ID token. Sign in through the frontend to test token round-trip without
copying a token into shell history. The protected readiness route also tests
the deployed Lambda's base-table access, all three GSI queries, and
transactional write/delete permissions.

Verify the table, billing mode, and three active GSIs:

```sh
aws dynamodb describe-table \
  --table-name BlanketRun \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE" \
  --query 'Table.{Status:TableStatus,Billing:BillingModeSummary.BillingMode,Keys:KeySchema,GSIs:GlobalSecondaryIndexes[].{Name:IndexName,Status:IndexStatus,Keys:KeySchema}}' \
  --output table

aws dynamodb describe-time-to-live \
  --table-name BlanketRun \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE"
```

TTL is for cleanup only; it is not a reservation stock-release mechanism.

Verify Cognito groups and the S3 bucket policy/CORS:

```sh
COGNITO_USER_POOL_ID="$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue | [0]" \
  --output text)"
UPLOAD_BUCKET="$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --query "Stacks[0].Outputs[?OutputKey=='UploadBucketName'].OutputValue | [0]" \
  --output text)"

aws cognito-idp describe-user-pool \
  --user-pool-id "$USER_POOL_ID" \
  --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --query 'UserPool.{Status:Status,Name:Name,AutoVerified:AutoVerifiedAttributes}' \
  --output table
aws cognito-idp list-groups \
  --user-pool-id "$USER_POOL_ID" \
  --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --query 'Groups[].GroupName' --output table
aws s3api get-public-access-block \
  --bucket "$UPLOAD_BUCKET" --region "$AWS_REGION" --profile "$AWS_PROFILE"
aws s3api get-bucket-cors \
  --bucket "$UPLOAD_BUCKET" --region "$AWS_REGION" --profile "$AWS_PROFILE"
```

After confirming the test pool and group names, provision the five test
users and sign in as each role through the frontend. The helper keeps the
password out of process arguments and removes its mode-600 temporary request
file on exit:

```sh
read -s -r -p "Temporary test password: " DEV_PASSWORD
printf '\n'
export USER_POOL_ID DEV_PASSWORD
bash infrastructure/scripts/create-users.sh
unset DEV_PASSWORD
```

Use only a disposable development pool and a temporary password. Do not
reuse personal or production credentials.

## Safe cleanup

Do not delete the stack until you have verified the AWS account, region, stack name, and that the development data is disposable. Stack deletion removes its DynamoDB table and Cognito pool; S3 deletion can fail while objects remain.

Inspect the resources first:

```sh
aws cloudformation list-stack-resources \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --output table
aws s3api list-objects-v2 \
  --bucket "$UPLOAD_BUCKET" \
  --region "$AWS_REGION" --profile "$AWS_PROFILE" \
  --query 'Contents[].Key' --output table
```

Back up any data you need and obtain approval before removing resources. Only when the stack is confirmed to be disposable and its S3 bucket is empty, run:

```sh
sam delete \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --profile "$AWS_PROFILE"
```

## Local verification results (2026-12-18)

Verified with Docker Desktop 29.10.2 on ARM64, Node.js 22.24.0, and
`amazon/dynamodb-local:latest`:

- The local `BlanketRun` table is `ACTIVE`, uses `PAY_PER_REQUEST`, and has
  `PK`/`SK` as its primary key.
- GSI1, GSI2, and GSI3 are all `ACTIVE` with their expected `GSIxPK` hash and
  `GSIxSK` range keys. TTL is `ENABLED` on `ttl`.
- `dev:db:check` passed table read, queries on all three GSIs, and conditional
  transactional write/delete access.
- The setup/check scripts and local server rejected missing or non-exact
  endpoints; a missing-endpoint check was run with the AWS profile configured
  and stopped before making any AWS request.
- The DynamoDB Local container was recreated with the explicit
  `127.0.0.1:8000:8000` port binding. Docker inspection confirmed that port
  `8000` is published only on `127.0.0.1`, not `0.0.0.0`.
- Local `GET /api/v1/health` returned HTTP 200 with the required JSON.
- Unauthenticated local `GET /api/v1/health/ready` returned HTTP 401, as
  required. A Lambda invocation with simulated API Gateway authorizer claims
  returned HTTP 200 and reported DynamoDB and all three indexes ready. This
  exercises the protected handler and local database, but does not replace
  verification through a real Cognito authorizer.
- The frontend displayed `API Online` against the local API at
  `http://localhost:5173`.
- Backend tests: 19 passed; backend typecheck: passed; frontend production
  build: passed; `sam validate --lint`: passed; `sam build`: passed.
- Shell syntax and `git diff --check` passed. `cfn-lint` was not installed and
  was skipped.

The development stack was deployed in `ap-south-1`, and CloudFormation reports
`CREATE_COMPLETE`. Live API health, Cognito sign-in and role tests, frontend
health against the deployed API, and deployed Lambda-to-DynamoDB connectivity
were not verified as part of this audit.

## Phase 0 acceptance and known limitations

- [x] SAM template defines the table, three GSIs, TTL cleanup, private S3 bucket, Cognito groups/client, HTTP API, and WebSocket API.
- [x] Public liveness and protected Cognito `/auth/me` routes are implemented; local requests verify ID-token signature, issuer, audience, and role group.
- [x] Protected readiness probes DynamoDB reads, all three GSIs, and conditional transactional write/delete access without a table scan.
- [x] Local setup, connectivity, and Lambda readiness invocation were verified against DynamoDB Local; local DB commands require exactly `http://localhost:8000`.
- [x] Development stack `blanket-run-phase0-dev` is deployed in `ap-south-1`; CloudFormation reports `CREATE_COMPLETE`.
- [ ] Deployed resource configuration and access are verified, including DynamoDB table/GSIs, S3, and Cognito.
- [ ] Deployed API health, Cognito sign-in and all five role groups, protected `/auth/me` and readiness, and Lambda DynamoDB access are verified.
- [x] The frontend health integration has been exercised against the local API.
- [ ] The frontend health integration has been exercised against the deployed API.
- WebSocket routes package and invoke the placeholder, but `$connect` intentionally returns `401`; authentication, connection storage, and broadcasts are deferred.
- DynamoDB Streams/EventBridge consumers, SQS/DLQs, and the EventBridge Scheduler expiry worker are deferred; no Phase 0 code consumes them.
- SAM build/validation and application tests passed locally. AWS resource checks remain blocked until an approved deployment is available.
