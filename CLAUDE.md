# Ztrack — Developer Notes

Ztrack (by [ZKQY Technologies](https://zkqy.in)) is a multi-tenant car rental SaaS: Vite + React 19 + TypeScript in `src/`, and a Supabase backend in `supabase/` (ordered SQL migrations and Deno Edge Functions), packaged via Docker (`Dockerfile`) and deployed to the production VPS via GitHub Actions + GHCR.

## Setting Ztrack up

When setting up a fresh Ztrack environment from scratch, follow the **ztrack-setup** skill (`.claude/skills/ztrack-setup/SKILL.md`).

`npm run setup:check` is a read-only checklist of where the folder stands. Run it at the start of a session and between stages. `npm run setup:site -- <domain>` checks a deployed site, read-only.

## Rules that always apply

- **Secrets never go in `VITE_` variables.** Everything prefixed `VITE_` is compiled into the browser bundle. The frontend needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`VITE_SUPABASE_ANON_KEY` also works as the legacy name). Never print a secret key, access token, database password, or invitation link back to the user.
- **The database schema is the migration history.** Never edit an existing applied file in `supabase/migrations/` for live schema changes; create a new, later-dated migration instead. Apply migrations with `supabase db push` after verifying with `--dry-run`.
- **Confirm the target Supabase project before any remote CLI command.** `supabase/.temp/project-ref` must match the target project. `npm run setup:check` fails when they differ.
- **Never run destructive checks against live production.** Never run `supabase db reset --linked` or `npm run smoke:live` against a live production project; `smoke:live` is only for disposable test projects.
- **Never force-push or rewrite shared remote history.**
- **Do not weaken security boundaries as a side effect.** Keep Row Level Security policies, authorization functions, and payment webhook signature verification strict.

## Checking work

- `npm run verify` — format, lint, typecheck, unit + database tests (PGlite), and production build.
- `npm run build` — verify TypeScript + Vite production build.
- Database tests in `supabase/tests/` replay every migration on a fresh in-memory Postgres (PGlite).
