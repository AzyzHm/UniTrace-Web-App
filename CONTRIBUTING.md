# Contributing to UniTrace

Thanks for your interest in UniTrace. Contributions are welcome, and this guide explains how to make
them.

By taking part, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Report a bug.** Open an issue with the
  [bug report](https://github.com/AzyzHm/UniTrace-Web-App/issues/new?template=bug_report.yml)
  template.
- **Report a documentation problem.** Wrong, missing or outdated docs (READMEs, Swagger, Postman
  collection) go in the
  [documentation](https://github.com/AzyzHm/UniTrace-Web-App/issues/new?template=documentation.yml)
  template.
- **Suggest a feature.** Use the
  [feature request](https://github.com/AzyzHm/UniTrace-Web-App/issues/new?template=feature_request.yml)
  template.
- **Open a pull request.** Public pull requests are welcome for work that is **already described in
  an open issue**: a reported bug, an accepted feature request or a documentation fix.

> **Security vulnerabilities are never reported in an issue.** Follow [SECURITY.md](SECURITY.md)
> and send them by email.

## Before you open an issue

- Search the [existing issues](https://github.com/AzyzHm/UniTrace-Web-App/issues) first. If one
  already covers your problem, add your details there instead of opening a new one.
- Keep one problem or one idea per issue.
- Never paste secrets, tokens, passwords or personal data in an issue.

## Pull requests

### 1. Pick an issue

Pull requests must be linked to an existing issue. If there is none for your change, open one first
and wait for a maintainer to confirm it, so no work is wasted. Comment on the issue to say you are
working on it.

### 2. Set up the project

You need Node.js **24 or newer** and a MongoDB database (local or MongoDB Atlas).

```bash
git clone https://github.com/AzyzHm/UniTrace-Web-App.git
cd UniTrace-Web-App/backend
npm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

Set at least `MONGODB_URI` in `.env`, then start the API with `npm run dev`. The
[README](README.md#3-getting-started) has more details.

### 3. Create a branch

Branch from `main`, and use a short name that says what the branch does:

```bash
git checkout -b fix/42-refresh-token-expiry
```

Use the prefixes `feat/`, `fix/`, `docs/`, `refactor/`, `test/` and `chore/`, followed by the issue
number.

### 4. Make your change

- Follow the existing structure (routes, controllers, services, repositories, validators) and
  coding style.
- Add or update tests for every change in behavior.
- When you add or change an endpoint, update its Swagger file in `backend/src/docs/` and the Postman
  collection in `backend/docs/`.

### 5. Commit

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org):

```
<type>(<optional scope>): <short summary>
```

Examples:

```
feat(search): add a date range filter
fix(auth): reject an expired refresh token
docs(swagger): document the admin statistics endpoint
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `ci`.

### 6. Check your work

Run these commands inside `backend/` before you push. CI runs the same checks on every pull request
and does not merge a failing one.

```bash
npm run format:check   # Prettier (run npm run format to fix)
npm run lint           # ESLint
npm test               # Unit and integration tests
```

### 7. Open the pull request

- Target the `main` branch.
- Write `Closes #<issue number>` in the description, so the issue closes on merge.
- Explain what changed and how you tested it. Add screenshots for visible changes.
- Keep a pull request focused on one issue. Small pull requests are reviewed faster.

A maintainer reviews it and may ask for changes. Once it is approved and CI passes, it is merged.

## License

By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE), like the rest of the project.