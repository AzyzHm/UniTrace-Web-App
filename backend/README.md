# UniTrace backend

REST API of UniTrace, the lost-and-found platform of the university. Students and staff declare lost or found items, the API matches lost and found declarations automatically with AI embeddings, and the two owners confirm the handover through the app.

## Table of contents

1. [Overview](#1-overview)
2. [Tech stack](#2-tech-stack)
3. [Getting started](#3-getting-started)
4. [Environment variables](#4-environment-variables)
5. [Scripts](#5-scripts)
6. [Architecture](#6-architecture)
7. [Features](#7-features)
8. [API endpoints](#8-api-endpoints)
9. [Authentication and error format](#9-authentication-and-error-format)
10. [Tests](#10-tests)
11. [Postman collection](#11-postman-collection)
12. [Source file reference](#12-source-file-reference)

## 1. Overview

- Every API route is under `/api/v1`. `/health` and the docs sit outside it so they are never rate limited.
- Interactive docs (Swagger UI) at `/api-docs`, raw OpenAPI spec at `/api-docs.json`. The spec is the source of truth for request and response shapes.
- Only university email addresses can register (`ALLOWED_EMAIL_DOMAINS`).
- The code is organized by layer (routes, controllers, services, repositories, models, ...) and, inside each layer, by domain: `auth`, `users`, `declarations`, `matching`, `notifications`, `search`, `admin`, `common`.

## 2. Tech stack

| Area          | Choice                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- |
| Runtime       | Node.js 24, ES modules                                                                  |
| Web framework | Express 5, helmet, cors, cookie-parser, express-rate-limit                              |
| Database      | MongoDB with Mongoose 9                                                                 |
| Validation    | Joi                                                                                     |
| Auth          | JSON Web Tokens (access) + hashed refresh tokens (httpOnly cookie), bcrypt              |
| Uploads       | multer (memory storage), magic-byte type check                                          |
| AI matching   | Transformers.js (`@xenova/transformers`): multilingual MiniLM for text, CLIP for images |
| Email         | AgentMail (console fallback outside production)                                         |
| Logging       | pino (pino-pretty in development)                                                       |
| API docs      | swagger-jsdoc + swagger-ui-express                                                      |
| Tests         | vitest, supertest, mongodb-memory-server                                                |
| Code quality  | ESLint, Prettier (`singleQuote`, `printWidth: 100`, checked in CI)                      |

## 3. Getting started

Requirements: Node.js 24 or newer and a MongoDB instance (local or Atlas).

```bash
cd backend
npm install
cp .env.example .env      # then set at least MONGODB_URI
npm run seed              # optional: demo users and declarations (needs SEED_PASSWORD)
npm run dev               # http://localhost:3000, restarts on file change
```

- Check the server: `GET http://localhost:3000/health` returns `{ "status": "ok" }`.
- Open the docs: `http://localhost:3000/api-docs`.
- Without AgentMail keys, verification and reset codes are printed in the server log instead of being emailed.
- The first start downloads the matching models (a few hundred MB), then they are cached.

## 4. Environment variables

The variables are validated by `src/config/env.js` when the app starts. A bad value stops the server with the full list of problems.

| Variable                | Required           | Default                           | Purpose                                                                |
| ----------------------- | ------------------ | --------------------------------- | ---------------------------------------------------------------------- |
| `NODE_ENV`              | no                 | `development`                     | `development`, `test` or `production`                                  |
| `PORT`                  | no                 | `3000`                            | HTTP port                                                              |
| `LOG_LEVEL`             | no                 | `info`                            | pino level (`fatal` to `trace`, or `silent`)                           |
| `MONGODB_URI`           | **yes**            |                                   | `mongodb://` or `mongodb+srv://` connection string                     |
| `ALLOWED_EMAIL_DOMAINS` | no                 | `isamm.uma.tn,isamm.u-manouba.tn` | Comma-separated domains allowed to register                            |
| `AGENTMAIL_API_KEY`     | in production      |                                   | AgentMail API key                                                      |
| `AGENTMAIL_INBOX_ID`    | in production      |                                   | AgentMail sender inbox (an email address)                              |
| `CODE_HASH_SECRET`      | in production      | dev default                       | HMAC key for verification codes, at least 32 characters                |
| `JWT_ACCESS_SECRET`     | in production      | dev default                       | Signing key of access tokens, at least 32 characters                   |
| `JWT_ACCESS_EXPIRES`    | no                 | `15m`                             | Access token lifetime (`30s`, `15m`, `1h`, `1d`)                       |
| `UPLOAD_DIR`            | no                 | `uploads`                         | Folder for declaration pictures                                        |
| `CORS_ORIGINS`          | no                 | empty (no CORS)                   | Comma-separated exact origins, for example `http://localhost:5173`     |
| `TRUST_PROXY`           | no                 | `0`                               | Number of reverse proxies in front of the app (for correct client IPs) |
| `SEED_PASSWORD`         | for `npm run seed` |                                   | Password of every seeded account (8 to 72 chars, a letter and a digit) |

## 5. Scripts

Run from `backend/`.

| Command                | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| `npm run dev`          | Starts the API with `--watch` and `.env`                   |
| `npm start`            | Starts the API (production mode depends on `NODE_ENV`)     |
| `npm run seed`         | Inserts demo users and declarations, refused in production |
| `npm test`             | Runs every unit and integration test once                  |
| `npm run test:watch`   | Runs the tests in watch mode                               |
| `npm run lint`         | ESLint (`lint:fix` to fix automatically)                   |
| `npm run format:check` | Prettier check, as in CI (`format` to rewrite the files)   |

The seed creates an admin account `admin@<first allowed domain>` (for example `admin@isamm.uma.tn`) and regular users, all with `SEED_PASSWORD`. It does nothing if the admin already exists.

## 6. Architecture

### Request flow

```text
HTTP request
   │
   ▼
helmet ─► cors ─► rate limit ─► JSON parser ─► cookie parser ─► routes
                                                                  │
                                                                  ▼
               [requireAuth] ─► [requireAdmin] ─► validate(Joi schema) ─► [upload] ─► controller
                                                                                         │
                                                                                         ▼
                                                                  service ──► eventBus.emit(...)
                                                                     │              │
                                                                     ▼              ▼
                                                                repository      listeners
                                                                     │       (cleanup, matching,
                                                                     ▼        notifications, cache)
                                                              Mongoose model ──► MongoDB
                                                                     │
                                                                     ▼
                                                    presenter (whitelist) ─► JSON response

Any thrown error ─► notFound / errorHandler ─► { "error": { code, message, details } }
```

- Brackets mark steps that only some routes have. `requireAuth` runs on every group except `/auth`, `requireAdmin` only on `/admin`, uploads only on picture routes.
- Order inside a route: authentication first (an anonymous caller learns nothing about validation rules), then validation, then the controller.

### Layers

| Layer        | Folder                | Role                                                                                   |
| ------------ | --------------------- | -------------------------------------------------------------------------------------- |
| Entry point  | `server.js`, `app.js` | Connect to MongoDB, build the container, create the Express app, graceful shutdown     |
| Composition  | `container/`          | Builds every repository, service and listener once and injects their dependencies      |
| Routes       | `routes/`             | URL + HTTP method → middleware chain → controller                                      |
| Middlewares  | `middlewares/`        | Auth, role check, Joi validation, uploads, rate limits, 404 and error handling         |
| Validators   | `validators/`         | Joi schemas for body, params and query. Unknown fields are rejected                    |
| Controllers  | `controllers/`        | Read the request, call one service, pick a presenter, send the status code             |
| Services     | `services/`           | Business rules (permissions, status transitions, matching), emit events                |
| Repositories | `repositories/`       | The only code that queries MongoDB. Atomic updates, projections, aggregations          |
| Models       | `models/`             | Mongoose schemas and indexes                                                           |
| Presenters   | `presenters/`         | Whitelist of fields sent to the client, so private data never leaks by accident        |
| Events       | `events/`             | In-process event bus and listeners that connect domains without importing each other   |
| Constants    | `constants/`          | Enums, limits, transition table, configuration values shared by schemas and validators |

### Design principles

- **Dependency injection.** Every module exports a `createX({ deps })` factory. The container wires the real dependencies, tests pass fakes through `overrides`.
- **Domains talk through events.** For example, the users domain only emits `user.deleted`; declarations, notifications and saved searches clean up their own data in their listeners. A failing listener is logged and never breaks the action that emitted the event.
- **One source of truth.** Declaration status changes all go through `constants/declarations/transitions.js`; limits are shared by the Mongoose schema and the Joi validators.
- **Private by default.** Presenters are whitelists, `password` and `privateInfo` are `select: false`, and the identity of the other owner is revealed only after both sides accept a match.

### Domain events

| Event                       | Emitted by                       | Listeners                                                                 |
| --------------------------- | -------------------------------- | ------------------------------------------------------------------------- |
| `user.deleted`              | account deletion (self or admin) | declaration cleanup, notification removal, saved search removal, log line |
| `declaration.created`       | declaration service              | matching (embedding + candidate search), search filter cache              |
| `declaration.updated`       | declaration service              | matching (re-embed changed fields), search filter cache                   |
| `declaration.statusChanged` | declaration service, moderation  | matching (close or reopen matches), moderation notifications, cache       |
| `report.created`            | report service                   | none yet                                                                  |
| `report.treated`            | report service                   | notification to the report author                                         |

## 7. Features

### Accounts and authentication

- Registration restricted to university email domains, with a 6-digit email verification code (short lifetime, limited attempts, resend cooldown).
- Login returns a short access token (15 minutes) and sets a refresh token in an httpOnly cookie (30 days, limited to `/api/v1/auth`).
- Refresh token rotation with reuse detection: a token used twice ends every session of the user.
- Logout, forgot password and reset password by email code (every session ends after a reset).
- Responses never reveal whether an email is registered (same messages, same bcrypt timing).
- Profile: read and update (username, phone, email with re-verification), change password, delete account with password confirmation. A deleted account is anonymized, its sessions are revoked and its data is cleaned up.

### Declarations

- Create a lost or found declaration: title, description, category (14 categories), category attributes (brand, color, ...), date, location, optional picture and optional private information (the owner's proof of ownership, never shown to others).
- List my declarations with pagination and filters, read one declaration, edit it while it is open, delete it.
- Status lifecycle `pending → matched → resolved`, plus `expired`, `hidden` and `deleted`, driven by a single transition table. `GET /declarations/:id` returns `allowedTransitions`, so the client only shows actions that will succeed.
- Pictures: JPEG, PNG or WebP, type checked from the file content, stored under server-generated names, served by an authenticated route that applies the declaration's visibility rules. Student card pictures are never shown to other users.
- Other users only see a strict public view: no private information and no owner identity.

### AI matching

- Each declaration is turned into vectors: text with a multilingual model (French, English, Arabic), picture with CLIP. Private information is never embedded.
- A new or edited lost declaration is compared with open found declarations of the same category (and the reverse). The score combines description (50%), location (20%), date (15%) and picture (15%); a missing picture is skipped and the weights renormalized.
- Thresholds: a match needs a minimum description similarity and a minimum global score; each match gets a `high`, `medium` or `low` confidence. At most 5 matches are proposed per declaration.
- Correspondence workflow: both owners accept or refuse, either can request a verification, contact details are shared only after both accept, then each owner confirms the handover and both declarations become `resolved`. A full history of match events is stored.
- Hiding, deleting or resolving a declaration closes its open matches; a refused match only reopens if its score rises clearly. A user can also trigger a manual rematch.

### Search and saved searches

- Full-text search (French stemming, title weighted above description, accent-insensitive) with filters: type, category, status, location, color, has picture, date range, plus sorting and pagination.
- Facets (counts per category, type, status) and a cached `/search/filters` endpoint for the client's dropdowns.
- Non-admins only see active declarations; hidden and deleted statuses are admin-only.
- Saved searches (alerts) with a per-user limit, removed automatically when the account is deleted.

### Notifications

- In-app notifications for new matches, acceptance, refusal, verification requests, handover confirmation, closed matches, treated reports and moderation actions.
- List (newest first, optional unread only), mark one as read, mark all as read. A user can only reach their own notifications.

### Administration and moderation

- Any user can report a declaration (not their own, one open report per declaration) with a reason and a comment.
- Admins treat or dismiss reports, hide, restore or delete declarations (a reason is required), list and delete users, and read statistics (totals, correspondences per status, declarations per day over a date range).
- Every admin action writes an append-only audit log line (who, what, target, reason, time).

### Security

- helmet headers, CORS limited to configured origins, 10 kB JSON body limit.
- Rate limits: global per IP, failed auth attempts per IP, failed logins per IP and email, email-sending routes, search routes.
- Joi validation everywhere, unknown fields rejected (no mass assignment), ObjectId checks on route params.
- Passwords hashed with bcrypt, verification codes with keyed HMAC, refresh tokens with SHA-256. JWT algorithm pinned.
- The user is reloaded on every request, so a suspension or deletion applies immediately.
- Configuration validated at startup; production refuses to start without real secrets.

## 8. API endpoints

All paths below are relative to `/api/v1`, except `/health`. 🔒 = logged-in user, 🛡️ = admin. Full details in Swagger.

### Health

| Method | Path      | Access | Description                   |
| ------ | --------- | ------ | ----------------------------- |
| GET    | `/health` | public | Liveness probe (no `/api/v1`) |

### Auth (`/auth`)

| Method | Path                        | Access | Description                                      |
| ------ | --------------------------- | ------ | ------------------------------------------------ |
| POST   | `/auth/register`            | public | Create an account and email a verification code  |
| POST   | `/auth/verify-email`        | public | Verify the email with the code                   |
| POST   | `/auth/resend-verification` | public | Send a new verification code                     |
| POST   | `/auth/login`               | public | Get an access token and the refresh cookie       |
| POST   | `/auth/refresh`             | cookie | Rotate the refresh token, get a new access token |
| POST   | `/auth/logout`              | cookie | Revoke the session and clear the cookie          |
| POST   | `/auth/forgot-password`     | public | Email a password reset code                      |
| POST   | `/auth/reset-password`      | public | Set a new password with the code                 |

### Users (`/users`)

| Method | Path                 | Access | Description                           |
| ------ | -------------------- | ------ | ------------------------------------- |
| GET    | `/users/me`          | 🔒     | My profile                            |
| PATCH  | `/users/me`          | 🔒     | Update username, phone or email       |
| PATCH  | `/users/me/password` | 🔒     | Change my password                    |
| DELETE | `/users/me`          | 🔒     | Delete my account (password required) |

### Declarations (`/declarations`)

| Method | Path                        | Access | Description                                        |
| ------ | --------------------------- | ------ | -------------------------------------------------- |
| POST   | `/declarations`             | 🔒     | Create a declaration (multipart, optional picture) |
| GET    | `/declarations/mine`        | 🔒     | My declarations, paginated                         |
| GET    | `/declarations/:id`         | 🔒     | One declaration (owner or public view)             |
| PATCH  | `/declarations/:id`         | 🔒     | Edit my open declaration                           |
| PATCH  | `/declarations/:id/status`  | 🔒     | Change the status (transition table)               |
| DELETE | `/declarations/:id`         | 🔒     | Delete my declaration                              |
| GET    | `/declarations/:id/picture` | 🔒     | Download the picture (visibility rules apply)      |
| PUT    | `/declarations/:id/picture` | 🔒     | Add or replace the picture                         |
| DELETE | `/declarations/:id/picture` | 🔒     | Remove the picture                                 |

### Matching (`/correspondences`)

| Method | Path                                                  | Access | Description                            |
| ------ | ----------------------------------------------------- | ------ | -------------------------------------- |
| GET    | `/correspondences/me`                                 | 🔒     | All my matches                         |
| GET    | `/correspondences/declaration/:declarationId`         | 🔒     | Matches of one of my declarations      |
| POST   | `/correspondences/declaration/:declarationId/rematch` | 🔒     | Run matching again for a declaration   |
| GET    | `/correspondences/:id`                                | 🔒     | One match                              |
| POST   | `/correspondences/:id/accept`                         | 🔒     | Accept a match                         |
| POST   | `/correspondences/:id/refuse`                         | 🔒     | Refuse a match                         |
| POST   | `/correspondences/:id/verify`                         | 🔒     | Ask the other owner for a verification |
| POST   | `/correspondences/:id/recover`                        | 🔒     | Confirm the handover                   |

### Notifications (`/notifications`)

| Method | Path                      | Access | Description                     |
| ------ | ------------------------- | ------ | ------------------------------- |
| GET    | `/notifications`          | 🔒     | My notifications (`unreadOnly`) |
| PATCH  | `/notifications/:id/read` | 🔒     | Mark one as read                |
| POST   | `/notifications/read-all` | 🔒     | Mark all as read                |

### Search (`/search`)

| Method | Path                   | Access | Description                                   |
| ------ | ---------------------- | ------ | --------------------------------------------- |
| GET    | `/search/declarations` | 🔒     | Search with filters, sort, facets, pagination |
| GET    | `/search/filters`      | 🔒     | Values for the filter dropdowns (cached)      |
| GET    | `/search/:id`          | 🔒     | One declaration from the search results       |
| POST   | `/search/saved`        | 🔒     | Save a search (alert)                         |
| GET    | `/search/saved`        | 🔒     | My saved searches                             |
| DELETE | `/search/saved/:id`    | 🔒     | Delete a saved search                         |

### Reports and administration

| Method | Path                              | Access | Description                          |
| ------ | --------------------------------- | ------ | ------------------------------------ |
| POST   | `/reports`                        | 🔒     | Report a declaration                 |
| GET    | `/admin/reports`                  | 🛡️     | Open reports, oldest first           |
| PATCH  | `/admin/reports/:id`              | 🛡️     | Treat or dismiss a report            |
| POST   | `/admin/declarations/:id/hide`    | 🛡️     | Hide a declaration (reason required) |
| POST   | `/admin/declarations/:id/restore` | 🛡️     | Restore a hidden declaration         |
| DELETE | `/admin/declarations/:id`         | 🛡️     | Delete a declaration                 |
| GET    | `/admin/users`                    | 🛡️     | List users                           |
| DELETE | `/admin/users/:id`                | 🛡️     | Delete (anonymize) a user            |
| GET    | `/admin/stats`                    | 🛡️     | Statistics over a date range         |

## 9. Authentication and error format

### Authentication

1. `POST /auth/login` returns `{ accessToken, user }` and sets the `refreshToken` cookie (httpOnly, `SameSite=Strict`, `Path=/api/v1/auth`, `Secure` in production).
2. Send the access token on every protected call: `Authorization: Bearer <accessToken>`.
3. When it expires (`401`), call `POST /auth/refresh` with the cookie to get a new access token and a rotated cookie.
4. `POST /auth/logout` revokes the refresh token and clears the cookie.

Browsers must send requests with credentials (`credentials: 'include'`) and the frontend origin must be listed in `CORS_ORIGINS`.

### Errors

Every error uses the same shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "field": "email", "message": "\"email\" is required" }]
  }
}
```

| Status | Typical codes                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`, `INVALID_CODE`, `INVALID_QUERY`, `RELEVANCE_REQUIRES_Q`, `STATUS_FORBIDDEN` |
| 401    | `UNAUTHENTICATED`                                                                               |
| 403    | `FORBIDDEN`, `EMAIL_NOT_VERIFIED`                                                               |
| 404    | `NOT_FOUND`                                                                                     |
| 409    | `CONFLICT`, `SAVED_SEARCH_LIMIT`                                                                |
| 413    | `FILE_TOO_LARGE`                                                                                |
| 429    | `RATE_LIMITED` (with the wait time)                                                             |
| 500    | `INTERNAL_ERROR` (no internal detail is sent)                                                   |

## 10. Tests

```bash
npm test
```

- `tests/unit/` tests services, validators, presenters and helpers with fakes, no database.
- `tests/integration/` starts an in-memory MongoDB (`mongodb-memory-server`) and calls the real HTTP routes with supertest.
- `tests/helpers/` builds a test app (`build-test-app.js`), manages the test database (`test-db.js`) and generates sample images (`pictures.js`).
- Both folders follow the same domain split as `src/`.

Before pushing, run the same checks as CI:

```bash
npx prettier --check . && npx eslint . && npm test
```

## 11. Postman collection

The collection is in [`backend/postman/unitrace.postman_collection.json`](postman/unitrace.postman_collection.json). It contains every endpoint, grouped in folders: Health, Auth, Users, Declarations, Matching, Notifications, Search (with a "Test scenarios" subfolder), Reports and Administration.

1. In Postman, **Import** the file.
2. Set the `baseUrl` collection variable (default `http://localhost:3000`).
3. Run **Auth → Login**: the token is stored in `accessToken` automatically. Log in as the seeded admin to use the Administration folder (it uses `adminToken`).
4. Requests that create resources store their ids (`declarationId`, `correspondenceId`, `notificationId`, `savedId`, `reportId`, `userId`, ...) for the next requests.

## 12. Source file reference

What each file in `src/` does.

### Entry points

| File        | Role                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server.js` | Starts the API: connects to MongoDB, builds the container, warms up the matching models, creates the app, listens on `PORT` and shuts down cleanly on SIGINT/SIGTERM.                             |
| `app.js`    | `createApp()`: builds the Express app (helmet, CORS, global rate limit, JSON and cookie parsers, `/health`, Swagger, `/api/v1` router, 404 and error handlers). Used by the server and the tests. |

### `config/`

| File        | Role                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------- |
| `env.js`    | Validates the environment variables with Joi and exports a frozen `env` configuration object. |
| `logger.js` | pino logger: pretty output in development, JSON lines elsewhere.                              |

### `db/`

| File            | Role                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| `connection.js` | `connectDb` / `disconnectDb`: Mongoose connection with a short timeout, logs only the database name. |

### `container/`

| File               | Role                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `index.js`         | `createContainer()`: builds every domain in order and returns the frozen set of services; `overrides` lets tests swap any part. |
| `common.js`        | Shared parts: logger, clock, event bus, email service (AgentMail or console), user repository.                                  |
| `auth.js`          | Hashers, token service, auth repositories, auth/session/password-reset services and `requireAuth`.                              |
| `users.js`         | Profile, password change and account deletion services (reuses auth repositories to revoke sessions).                           |
| `declarations.js`  | Declaration repository, picture storage, declaration and cleanup services, declaration listeners.                               |
| `matching.js`      | Embedding, matching, correspondence and notification services, matching listeners.                                              |
| `notifications.js` | Registers the notification listeners (the service itself is built in `matching.js`).                                            |
| `search.js`        | Search and saved search repositories and services.                                                                              |
| `admin.js`         | Audit, report, moderation, admin user and stats repositories and services.                                                      |

### `routes/`

| File                                   | Role                                                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `index.js`                             | `createApiRouter()`: creates the controllers and mounts each route group under `/api/v1` when its services exist. |
| `auth/auth.routes.js`                  | `/auth` routes with their validators and auth rate limiters.                                                      |
| `users/user.routes.js`                 | `/users/me` routes, all behind `requireAuth`; password-checking routes are rate limited.                          |
| `declarations/declaration.routes.js`   | `/declarations` routes, including multipart upload and picture routes.                                            |
| `matching/correspondence.routes.js`    | `/correspondences` routes (list, read, accept, refuse, verify, recover, rematch).                                 |
| `notifications/notification.routes.js` | `/notifications` routes.                                                                                          |
| `search/search.routes.js`              | `/search` routes with search rate limiters.                                                                       |
| `reports/report.routes.js`             | `POST /reports` for any logged-in user.                                                                           |
| `admin/admin.routes.js`                | `/admin` routes, all behind `requireAuth` + `requireAdmin`.                                                       |

### `middlewares/`

| File                              | Role                                                                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth/require-auth.js`            | Verifies the Bearer token, reloads the user, refuses deleted (401) and suspended (403) accounts, sets `req.user`.                            |
| `admin/require-admin.js`          | Returns 403 unless `req.user` is an admin. Runs after `requireAuth`.                                                                         |
| `common/validate.js`              | `validate(schema, source)`: Joi validation of body, params or query; rejects unknown fields; returns all errors at once.                     |
| `common/validate-object-id.js`    | Checks that a route param is a valid MongoDB ObjectId.                                                                                       |
| `common/rate-limiters.js`         | Builds the rate limiters from `RATE_LIMITS`, with 429 responses in the shared error format; `noLimit` for tests.                             |
| `common/not-found.js`             | Turns any unmatched route into a 404 `NOT_FOUND` error.                                                                                      |
| `common/error-handler.js`         | Final error handler: maps `AppError`s, JSON parse errors and body-size errors to the shared format, logs and hides unexpected errors as 500. |
| `declarations/upload-picture.js`  | multer in memory, size limit, real image type check, `requirePicture`, and parsing of `attributes` sent as JSON in multipart forms.          |
| `search/validate-search-query.js` | Joi validation of the search query string (same options as `validate`).                                                                      |
| `search/validate-saved-search.js` | Joi validation of a saved search body.                                                                                                       |

### `validators/`

| File                                      | Role                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `auth/auth.validator.js`                  | Register (with allowed email domains), verify email, resend, login, forgot and reset password schemas; password rules.   |
| `users/user-fields.js`                    | Reusable fields: username, phone, university email, and the allowed-domain check.                                        |
| `users/user.validator.js`                 | Update profile, change password and delete account schemas.                                                              |
| `declarations/declaration-fields.js`      | Reusable declaration fields (title, type, description, location, category, real calendar date, attributes, privateInfo). |
| `declarations/declaration.validator.js`   | Create, update, status change, picture body, id params and "my declarations" query schemas.                              |
| `matching/correspondence.validator.js`    | Correspondence id params, declaration params, reaction body and list query schemas.                                      |
| `notifications/notification.validator.js` | Notification id params and list query schemas.                                                                           |
| `search/search.validator.js`              | Search query schema (text, filters, date range, sort, facets, pagination).                                               |
| `search/saved-search.validator.js`        | Saved search schema: optional name and at least one criterion.                                                           |
| `admin/admin.validator.js`                | List users query, user id params and delete user body schemas.                                                           |
| `admin/report.validator.js`               | Create report, list reports, report id and treat report schemas.                                                         |
| `admin/moderation.validator.js`           | Declaration id params and moderation reason schemas.                                                                     |
| `admin/stats.validator.js`                | Stats date range query schema.                                                                                           |

### `controllers/`

| File                                       | Role                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `auth/auth.controller.js`                  | Register, verify, resend, login, refresh, logout, forgot and reset password handlers; sets and clears the refresh cookie. |
| `users/user.controller.js`                 | Get and update my profile, change my password, delete my account.                                                         |
| `declarations/declaration.controller.js`   | Declaration CRUD, status change and picture handlers; chooses owner or public presenter.                                  |
| `matching/correspondence.controller.js`    | List, read, accept, refuse, verify, recover and rematch handlers.                                                         |
| `notifications/notification.controller.js` | List notifications, mark one or all as read.                                                                              |
| `search/search.controller.js`              | Search, filters, read one result, create, list and delete saved searches.                                                 |
| `admin/report.controller.js`               | Create a report (user), list and treat reports (admin).                                                                   |
| `admin/moderation.controller.js`           | Hide, restore and delete declarations.                                                                                    |
| `admin/admin-user.controller.js`           | List and delete users.                                                                                                    |
| `admin/stats.controller.js`                | Returns the statistics.                                                                                                   |

### `services/`

| File                                          | Role                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `auth/auth.service.js`                        | Registration, email verification and resend of the code.                                               |
| `auth/session.service.js`                     | Login, refresh token rotation with reuse detection, logout; constant-time behavior for unknown emails. |
| `auth/password-reset.service.js`              | Forgot password (sends a code) and reset password (ends every session).                                |
| `auth/verification-code.service.js`           | Issues, sends and checks 6-digit codes per purpose, with cooldown and attempt limit.                   |
| `auth/token.service.js`                       | Signs and verifies access JWTs (pinned algorithm, injectable clock).                                   |
| `auth/password-hasher.js`                     | bcrypt hash and compare.                                                                               |
| `auth/code-hasher.js`                         | Keyed HMAC of verification codes, bound to the user and the purpose.                                   |
| `auth/refresh-token-hasher.js`                | Generates random refresh tokens and hashes them with SHA-256.                                          |
| `users/profile.service.js`                    | Reads and updates the profile; an email change sends a new verification code.                          |
| `users/password-change.service.js`            | Changes the password, ends other sessions, issues a new token for the current device.                  |
| `users/account-deletion.service.js`           | Checks the password, anonymizes the account, revokes sessions and codes, emits `user.deleted`.         |
| `declarations/declaration.service.js`         | Declaration rules: create, list, read (owner or public), update, status transitions, pictures, events. |
| `declarations/declaration-cleanup.service.js` | On account deletion: deletes open declarations, clears private info and pictures of the others.        |
| `declarations/picture-storage.js`             | Saves, resolves and removes picture files under generated names (no path traversal, no overwrite).     |
| `matching/embedding.service.js`               | Loads the text and image models once and computes normalized vectors.                                  |
| `matching/matching.service.js`                | Embeds a declaration, finds candidates, scores them, creates or closes correspondences.                |
| `matching/correspondence.service.js`          | Correspondence workflow: accept, refuse, verify, recover, contact reveal, history and notifications.   |
| `matching/scoring.js`                         | Cosine similarity, weighted global score, thresholds and confidence level.                             |
| `matching/signals.js`                         | Date score: 1 on the same day, decaying with the gap.                                                  |
| `matching/text-normalizer.js`                 | Normalizes French/English/Arabic text and builds the text to embed (never `privateInfo`).              |
| `notifications/notification.service.js`       | Creates (never throws), lists and marks notifications as read, removes them on account deletion.       |
| `search/search.service.js`                    | Runs searches, applies status rules for non-admins, builds facets, caches filter values.               |
| `search/search-filter-builder.js`             | Builds the MongoDB filter from the search criteria (accent-insensitive regex, hidden-picture rule).    |
| `search/saved-search.service.js`              | Creates, lists and deletes saved searches with a per-user limit; cleans up on `user.deleted`.          |
| `admin/report.service.js`                     | Creates reports (rules: not own, not deleted, one open per user) and treats them; emits events.        |
| `admin/moderation.service.js`                 | Hide, restore and delete declarations through the transition rules, with a reason and an audit line.   |
| `admin/admin-user.service.js`                 | Lists users and deletes an account with the same anonymization as a self-deletion.                     |
| `admin/stats.service.js`                      | Builds the statistics response (totals, statuses, timeline) with zero-filled keys.                     |
| `admin/audit.service.js`                      | Writes one audit log line per admin action.                                                            |
| `common/email.service.js`                     | AgentMail email sender with timeout, code email template, and a console fallback for development.      |

### `repositories/`

| File                                       | Role                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `users/user.repository.js`                 | User queries: create, find, update, password change, anonymization.                      |
| `auth/refresh-token.repository.js`         | Stores hashed refresh tokens, claims them atomically, revokes them.                      |
| `auth/verification-code.repository.js`     | Upserts codes with the cooldown enforced in the query, counts attempts, deletes codes.   |
| `declarations/declaration.repository.js`   | Declaration queries, paginated lists, updates guarded by the expected status.            |
| `matching/matching.repository.js`          | Embeddings, candidate search, correspondences and match events.                          |
| `notifications/notification.repository.js` | Notification queries, always filtered by the owner.                                      |
| `search/search.repository.js`              | Search queries, facets and most-used locations and colors; never returns private fields. |
| `search/saved-search.repository.js`        | Saved search queries, filtered by the owner.                                             |
| `admin/report.repository.js`               | Report queries; treats a report only if it is still open.                                |
| `admin/audit-log.repository.js`            | Appends audit lines and reads the history of a target.                                   |
| `admin/user-admin.repository.js`           | Paginated user list for admins, without passwords.                                       |
| `admin/stats.repository.js`                | MongoDB aggregations for every statistic.                                                |

### `models/`

| File                                         | Role                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `users/user.model.js`                        | User: username, email, phone, hashed password (hidden), role, verification, suspension, deletion date.                            |
| `auth/refresh-token.model.js`                | Hashed refresh token, expiry and `usedAt` for reuse detection.                                                                    |
| `auth/verification-code.model.js`            | Hashed code per user and purpose, attempts, sent date.                                                                            |
| `declarations/declaration.model.js`          | Declaration: owner, type, category, attributes, date, location, picture filename, private info (hidden), status, previous status. |
| `declarations/declaration-search-indexes.js` | Text index (French, weighted title) and filter indexes used by search.                                                            |
| `matching/declaration-embedding.model.js`    | Text and image vectors of a declaration, kept apart from the declaration itself.                                                  |
| `matching/correspondence.model.js`           | A lost/found pair with scores, confidence, decisions and status; unique per pair.                                                 |
| `matching/match-event.model.js`              | History of what happened to a correspondence.                                                                                     |
| `notifications/notification.model.js`        | User, type, message, read flag and optional correspondence.                                                                       |
| `search/saved-search.model.js`               | Saved search: owner, optional name and criteria.                                                                                  |
| `admin/report.model.js`                      | Report: declaration, reporter, reason, comment, status, resolution; one open per user and declaration.                            |
| `admin/audit-log.model.js`                   | Append-only admin action log.                                                                                                     |

### `presenters/`

| File                                    | Role                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| `users/user.presenter.js`               | Public shape of the current user.                                                  |
| `declarations/declaration.presenter.js` | Owner view, public view and list summary of a declaration; builds the picture URL. |
| `matching/correspondence.presenter.js`  | Correspondence shape (contact only after both accept) and notification shape.      |
| `search/saved-search.presenter.js`      | Saved search shape with only the criteria that have a value.                       |
| `search/search-facets.presenter.js`     | Turns aggregation rows into `{ key, label, count }` facets.                        |
| `admin/report-admin.presenter.js`       | Admin view of a report (shows the reporter).                                       |
| `admin/user-admin.presenter.js`         | Admin view of a user account.                                                      |

### `events/`

| File                                      | Role                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `common/event-bus.js`                     | In-process event bus: `on` returns an unsubscribe function, `emit` awaits every listener and logs failures. |
| `declarations/declaration-listeners.js`   | On `user.deleted`, runs the declaration cleanup.                                                            |
| `matching/matching-listeners.js`          | On declaration created, updated or status changed, starts matching in the background.                       |
| `notifications/notification-listeners.js` | Notifies on treated reports and moderation, removes notifications on `user.deleted`.                        |

### `exceptions/`

| File           | Role                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app-error.js` | `AppError` and its subclasses (validation, unauthenticated, forbidden, not found, conflict, rate limited, ...), each with an HTTP status and a code. |

### `constants/`

| File                                 | Role                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `common/events.js`                   | Names of the domain events.                                                     |
| `common/roles.js`                    | `user` and `admin` roles, the `system` actor and `isAdminRole`.                 |
| `common/pagination.js`               | Default and maximum page sizes.                                                 |
| `common/rate-limits.js`              | Windows and limits of every rate limiter.                                       |
| `auth/code-purposes.js`              | Verification code purposes (email verification, password reset).                |
| `auth/verification-code.js`          | Code length, lifetime, maximum attempts and resend cooldown.                    |
| `auth/refresh-token.js`              | Refresh token lifetime, cookie name and cookie path.                            |
| `declarations/declaration-types.js`  | `lost` and `found`.                                                             |
| `declarations/declaration-status.js` | The six statuses and the default one.                                           |
| `declarations/transitions.js`        | Status transition table, `canTransition` and `getAllowedTransitions`.           |
| `declarations/categories.js`         | The 14 categories with labels and flags (`sensitive` hides the picture).        |
| `declarations/declaration-limits.js` | Field length limits shared by the schema and the validators.                    |
| `declarations/picture.js`            | Accepted image types, size limit and picture URL base.                          |
| `matching/matching-config.js`        | Model names, score weights, thresholds and matching limits.                     |
| `matching/correspondence.js`         | Correspondence statuses, decisions, confidence levels and event types.          |
| `matching/declaration-adapter.js`    | Which declaration statuses take part in matching and which fields are compared. |
| `notifications/notification.js`      | Notification types.                                                             |
| `search/search-options.js`           | Default and admin-only statuses, sorts, text length limits, cache lifetime.     |
| `search/facets-options.js`           | Facets that can be requested and their limits.                                  |
| `search/filter-labels.js`            | Display labels for types, categories, statuses and the picture filter.          |
| `search/saved-search-options.js`     | Saved search limit per user, name length and allowed criteria.                  |
| `admin/report-reasons.js`            | Report reasons.                                                                 |
| `admin/report-status.js`             | Report statuses (`open`, `treated`, `dismissed`).                               |
| `admin/audit-actions.js`             | Action names written in the audit log.                                          |

### `utils/`

| File                         | Role                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `auth/refresh-cookie.js`     | Sets and clears the refresh token cookie with the right flags and path. |
| `declarations/image-type.js` | Detects JPEG, PNG or WebP from the first bytes of a file.               |

### `docs/`

| File               | Role                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `swagger.js`       | Builds the OpenAPI spec from the YAML files and serves `/api-docs` and `/api-docs.json`. |
| `components.yml`   | Shared schemas, parameters, responses and security scheme.                               |
| `health.yml`       | `/health`.                                                                               |
| `auth.yml`         | Auth endpoints.                                                                          |
| `users.yml`        | Profile endpoints.                                                                       |
| `declarations.yml` | Declaration and picture endpoints.                                                       |
| `matching-api.yml` | Correspondence and notification endpoints.                                               |
| `search.yml`       | Search and saved search endpoints.                                                       |
| `admin.yml`        | Report, moderation, user management and statistics endpoints.                            |

### `seed/`

| File           | Role                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `seed-data.js` | Demo admin, users and declarations (matching lost/found pairs and one example of each status).                    |
| `run-seed.js`  | Inserts the seed data through the repositories; skipped if the admin already exists. Called by `scripts/seed.js`. |
