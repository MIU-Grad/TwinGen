# TwinGen Contributing Guide

## Branch Workflow

Never work directly on `main`.

Create feature branches from `develop`.

Example:

```bash
git checkout develop
git pull
git checkout -b feature/dashboard-ui
```

Examples of branch names:

- feature/dashboard-ui
- feature/research-agent
- feature/memory-layer
- bugfix/login-error
- docs/architecture-update

---

## Commit Naming

Use descriptive commit messages.

Examples:

```text
feat: add dashboard UI
fix: resolve agent routing bug
docs: update architecture diagram
test: add memory module tests
refactor: improve API structure
chore: update dependencies
```

---

## Pull Requests

Before creating a pull request:

- Run `npm run lint`
- Run `npm test`
- Ensure code builds successfully
- Pull latest changes from develop
- Resolve merge conflicts
- Update documentation if necessary

---

## Merge Flow

feature/*
    ↓
develop
    ↓
main

Direct pushes to main are prohibited.

---

## Code Quality

- Use meaningful variable names
- Remove unused code
- Keep functions small and readable
- Follow project structure

---

## Security

- Never commit API keys
- Never commit secrets
- Never commit .env files

Use environment variables instead.

---

## Documentation

Major architectural changes must be documented in:

docs/architecture/

before merging to main.