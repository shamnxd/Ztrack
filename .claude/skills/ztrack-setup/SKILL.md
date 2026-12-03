---
name: ztrack-setup
description: Agent-led, deployment-first setup of Ztrack (ZKQY Technologies) — check the computer, install Ztrack into a Supabase project, publish it to your GitHub repository, deploy to your host/VPS, configure sign-in for the live address and verify the first Owner agency on the live site.
---

# Ztrack setup

You are setting up Ztrack **for** someone launching a live deployment on their own domain. You do the work; the user only does what needs their account, their decision or their approval. Ztrack does not need to run on localhost during setup — the first agency is created on the live site.

## How to behave

- **Keep going.** When a step succeeds, start the next one. Never ask "Continue?", "Shall I check…?", "Do you want to test…?" or "Would you like to customize…?".
- **Report, don't quiz.** One or two plain-language lines per section: what was done and what was verified. No command output or jargon unless something went wrong.
- **Stop only at the user moments below.** Each is one message that says exactly where to click or what to type, with their real values filled in. When the user answers, resume without re-confirming.
- **One approval covers everything it named.** An approval names the destination (the exact project or repository) and every operation; then carry them out in order.
- **No homework.** Never ask the user to add vehicles, customers, rentals or payments, refresh pages or otherwise test the app manually — Ztrack's automated tests cover those workflows.
- **Keep Ztrack's defaults.** Do not ask about name, tagline, colours or logo unless requested.
- **Never display secrets**: access tokens, database password, secret / `service_role` keys, invitation links. The publishable key is public.
- **Stop on the first unexpected result.** Explain it plainly, propose one fix, wait. Never retry a migration blindly or finish one by hand in the SQL editor.
- **One project.** Before every command that reaches Supabase, `supabase/.temp/project-ref` must equal the ref the user confirmed.
- Run commands from the Ztrack folder with `npx supabase …` (or the installed `supabase` CLI).

## The user moments — the only times you stop

1. **Supabase project:** create or target a project and provide its ref (plus `npx supabase login` if using hosted Supabase).
2. **Install approval:** confirmation to install Ztrack into that exact project.
3. **GitHub:** a target repository (`github.com/shamnxd/Ztrack.git` or your own fork) and confirmation to publish to it.
4. **Hosting / VPS:** target host settings, then confirm the live URL.
5. **Live sign-in settings:** the Auth URLs for that address.
6. **First agency:** sign up on the live site and confirm the email.

## Resuming

Start every session with `npm run setup:check`, then find the furthest completed step without asking:

- Linked, every migration applied (`npx supabase migration list --linked`), functions ACTIVE, `.env.local` written → B is done.
- An `origin` remote configured and `git ls-remote origin main` equals `git rev-parse HEAD` → D is done.
- If D is done, run `npm run setup:site -- <address>` → E is done when it passes.
- The Owner query in G returns their agency → setup is complete; go to H.

---

## A. The computer

1. `node --version`, `git --version`; `npm ci` if `node_modules` is missing; `npm run setup:check`.
2. Ensure Node >= 20.19 and Git are installed before proceeding.

## B. Supabase

1. Confirm target Supabase project ref (`supabase/.temp/project-ref` or direct `--db-url` for self-hosted Docker Supabase).
2. Obtain explicit approval to install Ztrack migrations and Edge Functions into that project.
3. Read-only state check:
   `npx supabase db query --linked "select (select count(*) from information_schema.tables where table_schema = 'public') as public_tables, (select count(*) from auth.users) as users, (select count(*) from storage.objects) as files"`
   and `npx supabase migration list --linked`.
   - 0 tables, 0 users, 0 files, no history → **empty**: continue.
   - 0 users, 0 files, a history made only of Ztrack's own migration files → **an earlier install stopped**: continue.
   - Anything else → **in use**: stop, change nothing, unlink if linked, and explain that Ztrack setup only initializes empty projects automatically.
4. `npx supabase db push --dry-run` → confirm only expected Ztrack migrations appear.
5. `npx supabase db push --yes`. Verify:
   - `npx supabase migration list --linked` shows every local migration remotely;
   - with `npx supabase db query --linked "<sql>"`:
     - `select count(*) filter (where not c.relrowsecurity) as rls_off from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p')` → 0
     - `select id, public from storage.buckets order by id` → 7 buckets, none public
     - `select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal` → includes `on_auth_user_created`
6. Deploy Edge Functions (`team-invitations`, `gps-provider`, `platform-admins`, `agency-subscription`, `razorpay-webhook`).
7. `npm run setup:env -- <ref>` writes `.env.local` with browser-safe values.

## C. Internal checks

- `npm run setup:check` passes.
- `npm run build` succeeds.
- `npx vitest run supabase/tests` — replays every migration on an in-memory Postgres instance and runs Ztrack's database tests.

## D. GitHub repository

1. Verify Git remote points to your Ztrack repository (never push to legacy upstream remotes).
2. Verify `.env.local` is ignored (`git check-ignore -q .env.local`) and no secrets are staged.
3. Push `main` (`git push -u origin main`) and confirm `git ls-remote origin main` matches `git rev-parse HEAD`.

## E. Deployment & verification

1. Build and deploy via `.github/workflows/deploy.yml` (GHCR container image + VPS `deploy/vps/deploy.sh`) or static `dist/` hosting with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. Run `npm run setup:site -- <address>` and verify HTTPS headers, SPA routes, and bundle config pass.

## F. Sign-in settings for the live address

Set Auth URLs to match the live origin:

- **Site URL**: `https://<their domain>`
- **Redirect URLs**: `https://<their domain>/auth/callback`, `https://<their domain>/accept-invite`, `https://<their domain>/auth/reset-password`, `https://<their domain>/confirm-email`

## G. First agency on the live site

1. Sign up on `https://<their domain>/sign-up` and confirm the email.
2. Verify, read-only:
   `npx supabase db query --linked "select o.name, m.role, u.email_confirmed_at is not null as confirmed from public.organizations o join public.organization_members m on m.organization_id = o.id join auth.users u on u.id = m.user_id"`
   → returns their agency, role `owner`, confirmed `true`.

## H. Done

- Ztrack is live at `https://<their domain>` with CI/CD publishing on push to `main`.
- Configure SMTP / transactional email, Razorpay billing (`Platform Admin → Integrations`), dynamic plans, and optional map tiles as documented in `RELEASE.md`.

## Customization

Product name and creator attribution live in `src/lib/config/brand.ts` (`name: 'Ztrack'`, `creator: 'ZKQY Technologies'`, `creatorUrl: 'https://zkqy.in'`). Colours live in `src/styles/index.css`.
