# Contributing to KumoFumi

Thanks for contributing!

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   npm --prefix api install
   ```
2. Configure backend secrets:
   ```bash
   cp api/.dev.vars.example api/.dev.vars
   # Set ADMIN_PASSWORD, JWT_SECRET, and DRIVE_ENCRYPTION_KEY
   ```
   For your own Cloudflare deployment, copy `api/wrangler.toml.example` to `api/wrangler.toml` and fill in your D1/KV IDs and domain.
3. Initialize local D1 schema:
   ```bash
   npm --prefix api run db:init:local
   ```
4. Start frontend + API:
   ```bash
   npm run dev
   ```

## Checks Before Opening a PR

```bash
npm --prefix api test
npm run build
```

## Guidelines

- Never commit `.dev.vars`, API keys, tokens, or personal database IDs.
- Keep PRs focused and small; include tests for backend logic changes.
- Preserve existing API contracts and form rendering behavior unless explicitly breaking-change scoped.
