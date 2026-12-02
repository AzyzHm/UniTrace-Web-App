<p align="center">
  <img src="backend/public/unitrace_banner.jpg" alt="UniTrace banner" width="100%" />
  <img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white" alt="Node.js 24" />
  <img src="https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white" alt="Express 5" />
  <img src="https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white" alt="MongoDB" />
  <img src="https://img.shields.io/badge/Mongoose-9-880000?logo=mongoose&logoColor=white" alt="Mongoose 9" />
  <img src="https://img.shields.io/badge/Joi-validation-0080FF" alt="Joi" />
  <img src="https://img.shields.io/badge/JWT-auth-000000?logo=jsonwebtokens&logoColor=white" alt="JWT" />
  <img src="https://img.shields.io/badge/Transformers.js-AI_matching-FFD21E?logo=huggingface&logoColor=black" alt="Transformers.js" />
  <img src="https://img.shields.io/badge/Swagger-OpenAPI_3-85EA2D?logo=swagger&logoColor=black" alt="Swagger" />
  <img src="https://img.shields.io/badge/Vitest-tests-6E9F18?logo=vitest&logoColor=white" alt="Vitest" />
  <img src="https://img.shields.io/badge/ESLint-4B32C3?logo=eslint&logoColor=white" alt="ESLint" />
  <img src="https://img.shields.io/badge/Prettier-F7B93E?logo=prettier&logoColor=black" alt="Prettier" />
  <img src="https://img.shields.io/badge/Pino-logging-687634" alt="Pino" />
</p>

## Table of contents

1. [Overview](#overview)
2. [Context: why a university](#context-why-a-university)
3. [Design choices and justifications](#design-choices-and-justifications)
4. [Business rules](#business-rules)
5. [Edge cases](#edge-cases)
6. [Limits and future work](#limits-and-future-work)
7. [Team and Git workflow](#team-and-git-workflow)
8. [Getting started](#getting-started)
9. [Contributing](#contributing)
10. [Security](#security)
11. [License](#license)

## Overview

UniTrace helps students and staff of a university recover lost belongings. This repository is a
**backend-only project**: a REST API built with Node.js, Express and MongoDB.

What the API does:

- **Accounts.** Registration restricted to university email domains, email verification, login with
  short-lived access tokens and rotating refresh tokens, password reset.
- **Declarations.** Users declare an item they lost or found, with a category, a place, a date and
  pictures. Each declaration follows a life cycle (`pending`, `matched`, `resolved`, `expired`,
  `hidden`, `deleted`).
- **AI matching.** Lost and found declarations are compared on their text and pictures with
  embedding models, and likely matches are proposed to both owners. They can accept, refuse, ask
  for verification and confirm the handover.
- **Search.** Combined filters, full-text search, sorting, facets and saved searches.
- **Notifications.** In-app notifications for matches, reports and moderation.
- **Moderation.** Users report suspicious declarations. Admins treat reports, hide, restore or
  delete declarations, manage users and see dashboard statistics.

The interactive API documentation is served by the running API at `/api-docs` (Swagger UI).

> **Full documentation:** architecture, every endpoint, error codes, validation rules and
> environment variables are in [backend/README.md](backend/README.md).

## Context: why a university

The subject leaves the context open. We chose **a university campus (ISAMM)**.

**Why this context.** A campus is a closed community: every student and staff member has an
institutional email address, the places are known and limited (library, lecture halls,
cafeteria…), and the lost items are typical (student cards, phones, laptops, chargers,
calculators, keys). Today, lost items are handled by hand: a desk, a notebook, Facebook groups.
There is no search, no follow-up and no way to know who declared what.

**What the context changed in the application.**

| Area         | What we added for the campus                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Users        | Only university email domains can register (`isamm.uma.tn`, `isamm.u-manouba.tn`, configurable), checked with a 6-digit email code |
| Categories   | 14 categories that match what students lose: student card, phone, laptop, charger, calculator, keys, bag, earbuds, clothes, books… |
| Privacy rule | The student card is a **sensitive** category: its picture is hidden from other users (name, photo and student number)              |
| Places       | Declarations name a campus place; search ignores accents and case (`bibliotheque` finds `Bibliothèque`)                            |
| Language     | French full-text index for search; the matching normalizes Arabic text as well as accents                                          |
| Handover     | Contact details are only shared after both owners accept a match; `privateInfo` lets the real owner prove the item is theirs       |
| Moderation   | Any user can report a declaration; admins of the university moderate                                                               |

## Design choices and justifications

Each choice below says **what we chose, why, and what we could have done instead**.

### Architecture: layers and dependency injection

- **Choice.** A layered architecture. Every request follows the same path:
  `route → requireAuth → validate (Joi) → controller → service → repository → MongoDB`, and a
  **presenter** shapes the response. Each component is a factory (`createXxx({ deps })`) and all of
  them are wired once in `src/container/`.
- **Why.** Each file has one job: the controller speaks HTTP, the service holds the business rules,
  the repository is the only code that talks to MongoDB, the presenter chooses which fields leave
  the server. A change stays local, a service can be tested without a server, and four pairs of
  students could work in parallel in their own folders. The app and the tests are wired the same
  way, and a test can replace one piece (fake email sender, fake clock).
- **Alternatives.** Everything in the route handlers: faster at the start, but mixes HTTP, rules and
  database, and becomes impossible to maintain with eight people. NestJS or a DI framework
  (InversifyJS): heavier to learn for the whole team, with no real gain at this size.

### Communication between modules: an event bus

- **Choice.** Domains publish facts on an in-process event bus (`declaration.created`,
  `declaration.updated`, `declaration.statusChanged`, `user.deleted`, `report.created`,
  `report.treated`). Other domains subscribe.
- **Why.** The declarations module does not know the matching, search or notification modules.
  Matching was plugged in by listening to `declaration.created`, without changing the declarations
  code. A failing listener is logged and never breaks the user's request.
- **Alternatives.** Direct calls between services: every new feature would require editing the
  declarations service. A message broker (RabbitMQ, Redis): durable and scalable, but an extra
  service to install and run for a student project.

### One source of truth, frozen constants

- **Choice.** Statuses, roles, categories, limits, rate limits, events and the status transition
  table live in `src/constants/` and are frozen with `Object.freeze`. The configuration (`env`) and
  the container are frozen too.
- **Why.** The Mongoose schemas and the Joi validators read the same limits, so they can never
  disagree. Freezing prevents a module from changing a shared value by mistake
  (`ROLES.ADMIN = 'user'`), a bug that would silently break the whole application.
- **Alternatives.** Values repeated in each file: they drift apart over time.

### Data validation: Joi

- **Choice.** Every route validates its body, params and query with a Joi schema through the
  `validate` middleware, with `abortEarly: false` (all errors at once), type conversion, and
  **unknown fields rejected**. Joi also validates the `.env` file at startup. Mongoose keeps a
  second, last line of validation before writing.
- **Why.** Readable, reusable schemas; the client gets the full list of invalid fields; rejecting
  unknown fields blocks mass assignment (`"role": "admin"`, `"status": "resolved"`); a wrong
  configuration stops the server at startup instead of failing later.
- **Alternatives.** express-validator: field-by-field chains in the routes, more verbose and less
  reusable. Zod: excellent, but designed first for TypeScript. Mongoose validation only: runs too
  late (after the controller and the service) and does not cover URL params or query strings.

### Error handling: typed errors and one central handler

- **Choice.** Business errors are classes (`AppError`, `ValidationError`, `UnauthenticatedError`,
  `ForbiddenError`, `NotFoundError`, `ConflictError`, `RateLimitedError`…). Any layer throws, and
  Express 5 forwards the error to a single `error-handler` that always answers
  `{ "error": { "code", "message", "details" } }`.
- **Why.** No `try/catch` or hand-written error response in every controller; the same format on
  every route; the stable `code` (for example `EMAIL_NOT_VERIFIED`) lets a frontend show the right
  message. Unexpected errors are fully logged on the server but the client only receives a generic
  500, without stack traces or internal details.
- **Alternatives.** A `try/catch` and `res.status().json()` in each controller: repeated code,
  inconsistent formats, easy to forget a case.

### Authentication: short JWT + rotating refresh token

- **Choice.** Login returns a JWT **access token** (15 minutes, sent in `Authorization: Bearer`)
  and sets a **refresh token** (30 days) in an `httpOnly`, `SameSite=strict` cookie limited to
  `/api/v1/auth`. Refresh tokens are stored hashed (SHA-256) and **rotated** on each use; reusing
  an old one revokes every session of the user. `requireAuth` reloads the user on every request.
- **Why.** The token sent everywhere is short-lived; the long-lived one cannot be read by
  JavaScript (XSS) nor sent by another site (CSRF), and can be revoked because it is stored. Reuse
  detection stops a stolen refresh token. Reloading the user makes a deletion or suspension take
  effect immediately. The JWT only contains the user id: the role is read from the database, so a
  demoted admin loses their rights at once.
- **Alternatives.** One long-lived JWT: cannot be revoked if stolen. Server-side sessions only: a
  database lookup for the whole session state on every request. Tokens in `localStorage`: readable
  by any injected script.

### Passwords and codes

- **Choice.** Passwords hashed with **bcrypt** (cost 12, max 72 characters). Email codes are 6
  digits, valid 10 minutes, 5 attempts, single use, 2-minute resend cooldown, stored as an
  **HMAC-SHA256** with a server secret.
- **Why.** bcrypt is slow and salted, so a leaked database cannot be brute-forced cheaply. A
  6-digit code has only one million values: a plain hash could be reversed instantly, the HMAC
  secret prevents it. The 72-character limit matches what bcrypt actually uses.
- **Alternatives.** SHA-256 or MD5 for passwords: far too fast to resist brute force. Argon2: more
  recent, but bcrypt is proven and sufficient here.

### Protection against common attacks

| Threat                             | What we do                                                                                                                              |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Brute force on passwords and codes | 4 rate limiters; login is limited per IP **and** email (5 failures / 15 min) so one student does not block a whole campus sharing an IP |
| Account enumeration                | Same message whether the email exists or not; bcrypt runs on a dummy hash for unknown emails (same response time)                       |
| Mass assignment                    | Unknown fields rejected; services copy only whitelisted fields; `owner` and `status` set by the server                                  |
| Malicious uploads                  | Pictures kept in memory, 5 MB max, real type detected from the file bytes (JPEG, PNG, WebP), random file names, no path traversal       |
| Data leaks                         | `password` and `privateInfo` are `select: false`; presenters whitelist the returned fields                                              |
| Browser attacks                    | `helmet` security headers; CORS limited to the configured frontend origins                                                              |
| Secrets                            | Validated at startup, required (32+ characters) in production, never committed, never logged                                            |

### Pictures served by a route, not a public folder

- **Choice.** `GET /declarations/:id/picture`, behind authentication, applying the visibility rules
  of the declaration.
- **Why.** A public folder would expose the picture of a hidden or deleted declaration, or of a
  student card, to anyone who knows the URL.
- **Alternatives.** `express.static` or a public bucket: simpler, but no access control.

### Soft delete and anonymization

- **Choice.** A deleted declaration becomes `deleted` (with `deletedAt`), and its `privateInfo` and
  picture are erased. A deleted account is **anonymized** (`deleted_user_<id>`, email freed,
  password unusable), not removed.
- **Why.** Matches, reports, audit logs and statistics reference declarations and users. A hard
  delete would leave broken references and lose the history; anonymization removes the personal
  data while keeping everything consistent.
- **Alternatives.** Hard delete: simpler, but inconsistent data and no history.

### Matching: embeddings computed locally

- **Choice.** Text is turned into vectors with `paraphrase-multilingual-MiniLM` and pictures with
  `CLIP`, run locally with Transformers.js. The score is a weighted cosine similarity
  (description 50 %, place 20 %, date 15 %, picture 15 %; missing signals are ignored and the
  weights redistributed), after filtering candidates (opposite type, same category, ±90 days,
  different owner, 200 max). A match needs a description score ≥ 0.35 and a global score ≥ 0.5;
  only the top 5 are kept.
- **Why.** Embeddings understand meaning (« sac à dos » ≈ « sac de cours ») and several languages;
  running locally costs nothing and sends no student data to an external service.
- **Alternatives.** Keyword matching: misses synonyms and other languages. A cloud AI API: costs
  money and sends personal data outside the university.

### Search: MongoDB indexes

- **Choice.** Combined filters, a French text index (title weighted ×3), indexes on location, color
  and status/date, pagination (50 max), facets cached 5 minutes.
- **Why.** Fast queries even with many declarations; the text index ranks by relevance; the cache
  avoids recomputing filter lists on every request.
- **Alternatives.** Regex on every field: no index use, slow on large volumes. A search engine
  (Elasticsearch): powerful but another service to run.

### Notifications: in-app, event driven

- **Choice.** Notifications stored in MongoDB (`user`, `type`, `message`, `read`, date), created by
  listeners on domain events. Users list them (newest first, unread only), mark one or all as read.
- **Why.** Free, instant, no external dependency, with a read/unread state. Emails are only used
  where they are essential (verification and reset codes).
- **Alternatives.** Emails or push notifications for everything: cost and external services.
  Real-time (WebSocket): possible future improvement.

### API documentation: Swagger written in YAML

- **Choice.** OpenAPI 3 documentation written by hand, one YAML file per domain in
  `backend/src/docs/`, plus a shared `components.yml` (error format, auth, standard responses),
  merged by swagger-jsdoc and served at `/api-docs`.
- **Why.** Standard and interactive (try every route with the Authorize button); each pair
  documents its own domain; shared components keep the same error format everywhere; the files
  live in the repository and evolve with the code. A Postman collection
  (`backend/postman/unitrace.postman_collection.json`) runs the end-to-end scenario.
- **Alternatives.** A spreadsheet: we started with one, and it quickly became outdated because
  nothing ties it to the code. Generating the spec from code annotations: clutters the routes and
  gives poorer descriptions.

### Tooling

| Tool                   | Why                                                                              |
| ---------------------- | -------------------------------------------------------------------------------- |
| Express 5              | Required stack; forwards errors thrown in `async` handlers to the error handler  |
| Mongoose               | Schemas, enums, indexes declared in code, `select: false`, timestamps            |
| Pino                   | Structured JSON logs with levels, fast; readable in development with pino-pretty |
| ESLint + Prettier + CI | Same style for 8 people, checked automatically on every pull request             |
| Vitest + supertest     | Unit and integration tests on an in-memory MongoDB (never the real database)     |

## Business rules

**Declarations.** Required fields: `title`, `type` (`lost` or `found`), `description`, `date` (never
in the future), `location`, `category`. Optional: `attributes` (brand, color…), `privateInfo`,
`picture`. `owner` and `status` are set by the server. `type` and `privateInfo` cannot be changed
after creation.

**Who can do what.** Only the owner (or an admin) can edit, delete or change the status. The owner
can edit while the declaration is `pending` or `expired`. A `resolved` declaration is history: only
an admin can change it.

**Status life cycle.** Every status change goes through one table,
`backend/src/constants/declarations/transitions.js`:

| From       | To                             | Who                                      |
| ---------- | ------------------------------ | ---------------------------------------- |
| `pending`  | `resolved`, `deleted`          | Owner or admin                           |
| `pending`  | `matched`, `expired`           | System only                              |
| `pending`  | `hidden`                       | Admin                                    |
| `matched`  | `resolved`, `deleted`          | Owner or admin                           |
| `matched`  | `pending`                      | System                                   |
| `resolved` | `pending`, `hidden`, `deleted` | Admin only                               |
| `expired`  | `pending`, `deleted`           | Owner or admin                           |
| `hidden`   | its previous status, `deleted` | Admin (restores to `statusBeforeHidden`) |
| `deleted`  | —                              | Final                                    |

`GET /declarations/:id` returns `allowedTransitions`, so a frontend only shows the buttons that work.

**Private information.** Passwords are never returned. `privateInfo` is visible to the owner and
admins only. Student card pictures are hidden from other users. Contact details are shared only
after both owners accept a match.

## Edge cases

| Situation                                 | How UniTrace handles it                                                                                                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A user deletes their account              | Account anonymized, sessions and codes removed; open declarations deleted, others kept without private data; notifications and saved searches removed; related matches closed     |
| A declaration with a match is deleted     | Soft delete keeps references valid; the matching closes the related matches and notifies the other owner                                                                          |
| Several users claim the same item         | Only one accepted match per declaration (409 for a second one); "verify" reaction; `privateInfo` as proof of ownership; contacts shared only after mutual acceptance              |
| A legitimate declaration is reported      | A report hides nothing by itself; the admin can dismiss it (the reporter is notified); a wrongly hidden declaration is restored to its exact previous status                      |
| A user heavily edits a declaration        | `declaration.updated` triggers a new matching; weak proposals are closed; a refused match reopens only if its score rose by 10 points                                             |
| An item is found long after it was lost   | Matching searches ±90 days and includes `expired` declarations; the date score decreases gradually; the owner can reopen an expired declaration                                   |
| Huge amount of data                       | MongoDB indexes, pagination (50 max), count and page run in parallel, matching candidates capped at 200 with cached embeddings, rate limiting                                     |
| Personal information published by mistake | Dedicated `privateInfo` field; the owner can edit the text or remove the picture; student card pictures hidden; any user can report and an admin can hide the declaration at once |

## Limits and future work

We know these limits and how we would address them:

- **Automatic expiry.** The `expired` status and its rules exist, but no scheduled job moves old
  declarations to it yet. Next step: a daily job calling `changeStatusAsSystem(id, 'expired')`.
- **`matched` status.** Accepted matches do not move declarations to `matched` yet; the matching
  should call `changeStatusAsSystem` when both owners accept.
- **Location signal.** The location weight is defined in the scoring, but location vectors are not
  computed yet, so the score currently relies on description, date and picture.
- **In-memory event bus.** An event can be lost if the server stops at the wrong moment. In
  production we would use a message broker.
- **Pagination.** `skip/limit` slows down on very far pages; cursor-based pagination would scale
  better.
- **Notifications.** No real-time delivery; WebSocket or push notifications could be added.
- **Documentation.** The Swagger files are written by hand and can drift from the code; generating
  schemas from Joi or a contract test would prevent it.
- **Frontend.** This repository contains the backend API only.

## Team and Git workflow

The project was built by four pairs, each owning one domain:

| Pair | Domain                                    |
| ---- | ----------------------------------------- |
| 1    | Users, declarations and security          |
| 2    | Search and exploration                    |
| 3    | Matching and resolution                   |
| 4    | Administration, moderation and statistics |

Workflow: one branch per layer at the start (`feat/config_layer`, `feat/models_layer`…), then one
branch per feature or pair; every change merged through a pull request checked by CI (format,
lint, tests); commit messages follow the conventional style (`feat:`, `fix:`, `docs:`, `chore:`).

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org) **24 or newer**
- A MongoDB database: a local instance or a free [MongoDB Atlas](https://www.mongodb.com/atlas)
  cluster
- An internet connection on the first start, to download the AI models

### 1. Clone and install

```bash
git clone https://github.com/AzyzHm/UniTrace-Web-App.git
cd UniTrace-Web-App/backend
npm install
```

### 2. Configure the environment

Copy the example file:

```bash
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

> **Replace or empty every `<...>` placeholder before you start the API.** The configuration is
> validated at startup, and a leftover placeholder stops the server with
> `Invalid environment variables`. In development, a variable left empty (`KEY=`) takes its
> default value.

| Variable                                  | Development                                                                                                            | Production                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `MONGODB_URI`                             | **Required.** A `mongodb://` or `mongodb+srv://` URI, for example `mongodb://localhost:27017/unitrace`                 | Required                                        |
| `ALLOWED_EMAIL_DOMAINS`                   | Only these email domains can register (comma-separated). Leave empty for the default `isamm.uma.tn,isamm.u-manouba.tn` | Set to your university domains                  |
| `AGENTMAIL_API_KEY`, `AGENTMAIL_INBOX_ID` | Leave **both** empty: verification codes are then printed in the server console instead of being emailed               | Required. The inbox ID is an email address      |
| `CODE_HASH_SECRET`, `JWT_ACCESS_SECRET`   | Leave empty to use the development defaults                                                                            | Required, random strings of **32+ characters**  |
| `JWT_ACCESS_EXPIRES`                      | Leave empty for `15m`. Format: a number followed by `s`, `m`, `h` or `d`                                               | Optional                                        |
| `SEED_PASSWORD`                           | Password of the demo accounts (see step 5). 8 to 72 characters, at least one letter and one digit                      | Not used: the seed refuses to run in production |
| `CORS_ORIGINS`                            | Exact origins allowed to call the API, comma-separated, for example `http://localhost:5173`                            | Your frontend origin                            |
| `TRUST_PROXY`                             | Keep `0`                                                                                                               | Number of reverse proxies in front of the API   |

`NODE_ENV`, `PORT`, `LOG_LEVEL` and `UPLOAD_DIR` can keep the values from the example. The full
reference is in [backend/README.md](backend/README.md).

A minimal development `.env` looks like this:

```dotenv
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug
MONGODB_URI=mongodb://localhost:27017/unitrace
ALLOWED_EMAIL_DOMAINS=
AGENTMAIL_API_KEY=
AGENTMAIL_INBOX_ID=
CODE_HASH_SECRET=
JWT_ACCESS_SECRET=
JWT_ACCESS_EXPIRES=
UPLOAD_DIR=uploads
SEED_PASSWORD=Passw0rdDemo
CORS_ORIGINS=
TRUST_PROXY=0
```

### 3. Run the API

```bash
npm run dev                 # API on http://localhost:3000 with auto-reload
```

Check that it answers:

```bash
curl http://localhost:3000/health
# {"status":"ok"}
```

Then open **http://localhost:3000/api-docs** to explore and try every endpoint.

### 4. AI models

Matching uses two [Transformers.js](https://huggingface.co/docs/transformers.js) models from
Hugging Face:

| Use      | Model                                          |
| -------- | ---------------------------------------------- |
| Text     | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| Pictures | `Xenova/clip-vit-base-patch16`                 |

There is nothing to install by hand. The models are downloaded on the first start and cached
locally, so the first start takes longer and later starts work offline. The API answers
`/health` while the picture model loads in the background.

### 5. Load demo data (optional)

With `SEED_PASSWORD` set in `.env`:

```bash
npm run seed
```

The seed creates an admin (`admin@<first allowed domain>`, so `admin@isamm.uma.tn` by default), a
few users and declarations, all sharing the `SEED_PASSWORD`. It refuses to run in production.

### 6. Test, lint and format

All commands run inside `backend/`. CI runs the same checks on every pull request.

| Command                  | What it does                                   |
| ------------------------ | ---------------------------------------------- |
| `npm test`               | Run all tests (unit and integration)           |
| `npm test -- tests/unit` | Run the unit tests only                        |
| `npm run test:watch`     | Run the tests in watch mode                    |
| `npm run lint`           | Check the code with ESLint                     |
| `npm run lint:fix`       | Fix the ESLint problems that can be fixed      |
| `npm run format:check`   | Check the formatting with Prettier             |
| `npm run format`         | Format every file with Prettier                |
| `npm start`              | Start the API without auto-reload (production) |

The tests need no database: integration tests use an in-memory MongoDB, which downloads a `mongod`
binary on its first run.

## Contributing

Bug reports, documentation fixes and pull requests are welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before you start, and follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Never report a security vulnerability in a public issue. See [SECURITY.md](SECURITY.md) for how to
report it privately.

## License

UniTrace is licensed under the [Apache License 2.0](LICENSE).