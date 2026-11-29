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
2. [Getting started](#getting-started)
3. [Contributing](#contributing)
4. [Security](#security)
5. [License](#license)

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