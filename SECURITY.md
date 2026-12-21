# Security Policy

## Reporting a Vulnerability

Do **not** open a public issue for security vulnerabilities.
Instead, report it privately via GitHub Security Advisories (or contact the maintainer directly) with:

- Description of the vulnerability and impact
- Steps to reproduce
- Any suggested fix

## Required Production Secrets

All secrets must be injected via Cloudflare Worker Secrets (`wrangler secret put ... --env production`), never committed to git:

- `ADMIN_PASSWORD` — Superadmin login password
- `JWT_SECRET` — HMAC-SHA256 signing key for session JWTs (separate from `ADMIN_PASSWORD`)
- `DRIVE_ENCRYPTION_KEY` — 32-byte key for AES-256-GCM encryption of Google Drive tokens
- `RESPONSE_IDENTITY_SECRET` — HMAC key for duplicate-submission protection
