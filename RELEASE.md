# Release configuration

_Ztrack — Vehicle Rental Management SaaS, by [ZKQY Technologies](https://zkqy.in)_

What has to be set before an agency can use Ztrack, and what is optional. Nothing in
this file is a secret; it says which secrets exist and where they belong.

License: MIT — see [LICENSE](./LICENSE).

---

## Required for the core application

| What                            | Where it goes                             | Notes                                                                                                                                        |
| ------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Build environment (inlined at build time) | Supabase → Project Settings → API → Project URL (or self-hosted gateway URL).                                                                |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Build environment (inlined at build time) | The publishable key (`VITE_SUPABASE_ANON_KEY` is still accepted). The app refuses to start if a secret or `service_role` key is pasted here. |
| Database schema                 | `supabase/migrations/`, applied in order  | `supabase db push` applies all migrations cleanly in filename order. Nothing is created by hand.                                             |
| Edge Functions                  | `supabase/functions/`                     | `team-invitations`, `gps-provider`, `platform-admins`, `agency-subscription`, `razorpay-webhook`.                                            |
| Auth redirect URLs              | Supabase Auth URL Configuration           | The application origin, plus `/auth/callback`, `/accept-invite`, `/auth/reset-password` and `/confirm-email`.                                |
| Application base URL            | Nginx / Docker static SPA (`dist/`)       | `dist/` is a static SPA; `deploy/vps/nginx-web.conf` (and `public/.htaccess` for Apache/LiteSpeed) supplies the SPA fallback rewrite.        |

`VITE_APP_NAME` is optional and defaults to `Ztrack`.

Both `VITE_` values are public by definition — they are compiled into the browser
bundle. No server secret may ever be given a `VITE_` prefix.

---

## Optional integrations

Each integration degrades cleanly when unconfigured rather than faking functionality.

### Invitation & transactional email

| Secret / Env          | Turns on                                                                     |
| --------------------- | ---------------------------------------------------------------------------- |
| `TEAM_APP_URL`        | The origin invitation links point at. Required before any email can be sent. |
| `TEAM_EMAIL_PROVIDER` | `smtp` or `resend`, or unset for manual invite links only.                   |
| `SMTP_HOST` / `PORT`  | Self-hosted or external SMTP relay host/port (used when provider is `smtp`). |
| `SMTP_USER` / `PASS`  | SMTP authentication credentials.                                             |
| `TEAM_EMAIL_API_KEY`  | Provider API key (used when provider is `resend`).                           |
| `TEAM_EMAIL_FROM`     | Verified sender address (e.g. `Ztrack <noreply@zkqy.in>`).                   |

**Without email credentials, invitations still work.** The invitation is created and
the administrator receives a one-time link to share manually.

### GPS tracking

Administrators can connect one or more tracking providers (`Wialon`, `Traccar`,
`Teltonika`, or custom REST) directly inside the workspace under **GPS Tracking**.
Without a connected provider, the GPS page prompts to connect one.

### Razorpay subscriptions, trials & dynamic plans

| Secret                    | Turns on                                                      |
| ------------------------- | ------------------------------------------------------------- |
| `RAZORPAY_KEY_ID`         | The Razorpay key id. The prefix decides test or live mode.    |
| `RAZORPAY_KEY_SECRET`     | Creating plans and subscriptions, and the Checkout signature. |
| `RAZORPAY_WEBHOOK_SECRET` | The `razorpay-webhook` endpoint. No unsigned fallback exists. |

Razorpay credentials can also be configured dynamically from **Platform Admin →
Integrations** (stored encrypted in `platform_integration_configs`). Platform admins
manage monthly/yearly recurring plans, trial days, feature limits, and discount coupons
under **Platform Admin → Plans**.

### Fleet map basemap

`VITE_MAP_STYLE_URL` and `VITE_MAP_ATTRIBUTION`. Map tiles are an external style
endpoint. Unset, the fleet map still plots every vehicle without a third-party basemap.

---

## Before going live

1. `npm run verify` — format, lint, types, tests, build, all green.
2. Confirm every local migration in `supabase/migrations/` is applied remotely.
3. Build with the production `VITE_` values set; they are inlined, not read at runtime.
4. Deploy the container image (or `dist/` assets) and confirm SPA deep routes (`/settings`, `/rentals`) reload cleanly.
5. Sign up once on the live deployment and confirm the agency is provisioned and the Overview setup checklist appears.

## Deleting an agency

There is no delete-agency path in the browser product deliberately (`organizations`
carries SELECT and UPDATE policies for signed-in users and no DELETE policy). Removing a
tenant must go through:

```bash
SUPABASE_URL=https://ztrack.zkqy.in \
SUPABASE_SERVICE_ROLE_KEY=<service role key> \
  node scripts/delete-organization.mjs <organization-id> --confirm "Exact Agency Name"
```

The script removes private files across all seven organization-scoped storage buckets
first, and deletes the organization database row second. Cancel any paid Razorpay
subscription first (**Admin → Agencies → the agency → Move to Free**), or Razorpay keeps
charging an agency that no longer exists.
