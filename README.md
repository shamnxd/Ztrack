# Ztrack — Vehicle Rental Management SaaS

_Built by [ZKQY Technologies](https://zkqy.in)_

Ztrack is a multi-tenant SaaS platform for car and fleet rental agencies. Every agency operates inside an isolated workspace sharing one application and PostgreSQL database, managed through a dedicated Platform Admin portal.

## Core Modules

- **Overview & Calendar** — Live operational dashboard (pickups, returns, overdue contracts, maintenance alerts) and fleet timeline scheduling.
- **Rentals & Contracts** — Availability conflict protection, mileage & condition checklists, payments, security deposits, and generated PDF rental contracts.
- **Vehicles & Fleet Maintenance** — Vehicle profiles, utilization tracking, acquisition details, and expense attribution.
- **Multi-Provider GPS Tracking** — Real-time map positions, odometer sync, and unit linking across supported providers (Wialon, Traccar, Teltonika, Custom REST).
- **Customers & Team** — Customer records, role-based access (`owner`, `admin`, `manager`, `staff`), and email/link team invitations.
- **Expenses, Financing & Reports** — Categorized operating/fleet expenses, vendor normalization, lender financing schedules, and CSV/PDF reporting exports.
- **Platform Admin & Razorpay Billing** — Dynamic subscription plans, free trials, Razorpay recurring billing, discount coupons, SMTP/email configuration, and tenant management.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, MapLibre GL, React-PDF
- **Backend:** Supabase (PostgreSQL with Row Level Security, GoTrue Auth, PostgREST, Storage, Deno Edge Functions)
- **Deployment:** Docker (Nginx SPA container), GitHub Container Registry (GHCR), GitHub Actions CI/CD

## Local Development

```bash
npm ci
cp .env.example .env.local   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

### Scripts

| Command                          | Purpose                                                        |
| -------------------------------- | -------------------------------------------------------------- |
| `npm run dev`                    | Start Vite dev server at `http://localhost:5173`               |
| `npm run build`                  | Type-check (`tsc -b`) and build production bundle into `dist/` |
| `npm run preview`                | Preview the production `dist/` bundle locally                  |
| `npm run typecheck`              | Run TypeScript type checking                                   |
| `npm run lint`                   | Run ESLint across the repository                               |
| `npm run format:check`           | Check Prettier formatting under `src/`                         |
| `npm run test`                   | Run Vitest unit and PGlite PostgreSQL schema tests             |
| `npm run verify`                 | Run `format:check`, `lint`, `typecheck`, `test`, and `build`   |
| `npm run setup:check`            | Read-only environment, Supabase link, and Git remote checklist |
| `npm run setup:site -- <origin>` | Read-only live site reachability and bundle configuration test |

## Configuration

### Browser Build Variables (Public)

Only public values may use the `VITE_` prefix:

- `VITE_SUPABASE_URL` — Public HTTPS endpoint for Supabase API gateway
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable (`anon`) key
- `VITE_APP_NAME` — Optional display name override (defaults to `Ztrack`)
- `VITE_MAP_STYLE_URL` / `VITE_MAP_ATTRIBUTION` — Optional MapLibre basemap tile style URL & attribution

### Server & Edge Function Secrets

Configured on Supabase / server runtime only (never `VITE_`):

- **Email / SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `TEAM_EMAIL_PROVIDER`, `TEAM_EMAIL_API_KEY`, `TEAM_EMAIL_FROM`, `TEAM_APP_URL`
- **Billing (Razorpay):** Configured dynamically via **Platform Admin → Integrations**, or seeded via `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

## Production Deployment & CI/CD

Production runs as a Dockerized stack on Ubuntu (`deploy/vps/`):

- **CI/CD ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)):** On push to `main`, GitHub Actions runs `npm run verify`, builds the container via [Dockerfile](Dockerfile), publishes to `ghcr.io/shamnxd/ztrack`, and deploys to the VPS via `deploy/vps/deploy.sh`.
- **VPS Guide:** See [deploy/vps/README.md](deploy/vps/README.md) and [RELEASE.md](RELEASE.md).

## License

Copyright © 2026 [ZKQY Technologies](https://zkqy.in). Released under the [MIT License](LICENSE).
