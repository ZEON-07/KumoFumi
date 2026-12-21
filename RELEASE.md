# KumoFumi Public Release Guide

Checklist for publishing **KumoFumi** (`https://github.com/fossceal/forms`) as a public, production-ready open-source project.

---

## 1. Pre-Release Checks

```bash
# Install / sync lockfile
npm install
npm --prefix api install

# Run all unit & policy tests
npm --prefix api test

# Build production assets into dist/
npm run build
```

Verify no secrets or local state are staged:

```bash
git status
git check-ignore api/.dev.vars dist api/.wrangler
```

---

## 2. Production Secrets (Cloudflare Workers)

Set all required secrets in production (never commit them to Git):

```bash
npx --prefix api wrangler secret put ADMIN_PASSWORD --env production
npx --prefix api wrangler secret put JWT_SECRET --env production
npx --prefix api wrangler secret put DRIVE_ENCRYPTION_KEY --env production
npx --prefix api wrangler secret put RESPONSE_IDENTITY_SECRET --env production
npx --prefix api wrangler secret put GOOGLE_CLIENT_ID --env production
npx --prefix api wrangler secret put GOOGLE_CLIENT_SECRET --env production
npx --prefix api wrangler secret put GOOGLE_REDIRECT_URI --env production
```

Optional (Cloudinary for Super Admin / assigned admins):

```bash
npx --prefix api wrangler secret put CLOUDINARY_CLOUD_NAME --env production
npx --prefix api wrangler secret put CLOUDINARY_API_KEY --env production
npx --prefix api wrangler secret put CLOUDINARY_API_SECRET --env production
```

---

## 3. Deploy & Custom Domain

1. Deploy frontend (`dist/`) and API Worker:
   ```bash
   npm run deploy:api
   ```
2. Attach your custom domain in Cloudflare:
   - **Workers & Pages → `custom-forms-api` → Settings → Domains & Routes → Add Custom Domain** (`forms.ceal.in`).
   - Remove any conflicting old GitHub Pages `CNAME` record for `forms`.
3. Verify `https://forms.ceal.in` serves:
   - `/` (Sign In / Sign Up)
   - `/privacy.html` (Privacy Policy)
   - `/terms.html` (Terms of Service)
   - `/<username>/<slug>` (Short form URLs)

---

## 4. Publish Google OAuth App (Remove 7-Day Expiry & Warning Screen)

1. In **Google Cloud Console → Google Auth Platform → Branding**:
   - **Application home page:** `https://forms.ceal.in`
   - **Privacy policy link:** `https://forms.ceal.in/privacy.html`
   - **Terms of service link:** `https://forms.ceal.in/terms.html`
   - **Authorized domain:** `ceal.in`
2. In **Clients → Web client**:
   - **Authorized JavaScript origins:** `https://forms.ceal.in`
   - **Authorized redirect URIs:** `https://forms.ceal.in/api/storage/google/callback`
3. In **Data access**, confirm scopes:
   - `https://www.googleapis.com/auth/drive.file`
   - `https://www.googleapis.com/auth/userinfo.email`
4. Verify domain ownership in **Google Search Console**.
5. Under **Audience**, click **Publish App** and submit in **Verification centre**.

*(Because KumoFumi uses the restricted-free `drive.file` scope, no paid CASA security audit is required.)*

---

## 5. GitHub Public Release

1. Commit and push to `main`:
   ```bash
   git add .
   git commit -m "chore: prepare v1.0.0 public release"
   git push origin main
   ```
2. Wait for the **CI** GitHub Action (`.github/workflows/ci.yml`) to pass.
3. On GitHub → **Releases → Draft a new release**:
   - Tag: `v1.0.0`
   - Title: `KumoFumi v1.0.0`
   - Include highlights: Cloudflare Workers + D1, BYO Google Drive storage (`KumoFumi Forms/<Form>/assets|responses`), custom `/<username>/<slug>` links, duplicate protection (Browser / Unique Field / Google Account), Google-based password reset, Account Dashboard, and MIT open-source license.
4. Add screenshots/GIFs of the Builder, Public Form, and Account Dashboard to `README.md`.
