#!/usr/bin/env bash
# Zero-bloat Dockerized production deploy script for Ztrack on Ubuntu + aaPanel.
# Pulls prebuilt web image from GHCR (or builds locally when --image is omitted),
# pushes pending SQL migrations, updates Edge Functions, and prunes stale images.
#
# Usage:
#   bash /opt/ztrack/deploy/vps/deploy.sh [--pull | --no-pull] [--image ghcr.io/org/repo:tag]
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/ztrack}"
SUPABASE_DOCKER_DIR="${SUPABASE_DOCKER_DIR:-/opt/supabase/docker}"
BRANCH="${BRANCH:-main}"
DO_PULL="true"
IMAGE_OVERRIDE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-pull)
      DO_PULL="false"
      shift
      ;;
    --pull)
      DO_PULL="true"
      shift
      ;;
    --image)
      IMAGE_OVERRIDE="${2:-}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

echo "==> Starting Ztrack Docker production deploy (${BRANCH})..."
cd "${APP_DIR}"

if [[ "${DO_PULL}" == "true" ]]; then
  echo "==> Fetching latest ${BRANCH} from origin..."
  git fetch origin "${BRANCH}"
  git reset --hard "origin/${BRANCH}"
fi

if [[ ! -f "${APP_DIR}/.env.production" ]]; then
  echo "ERROR: ${APP_DIR}/.env.production is missing." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source "${APP_DIR}/.env.production"
set +a

if [[ -n "${POSTGRES_PASSWORD:-}" ]] && docker ps --format '{{.Names}}' | grep -qx 'supabase-db'; then
  echo "==> Applying pending Supabase database migrations..."
  DB_URL="postgresql://postgres:${POSTGRES_PASSWORD}@127.0.0.1:5432/postgres?sslmode=disable"
  if command -v supabase >/dev/null 2>&1; then
    supabase db push --db-url "${DB_URL}" --include-all
  else
    npx supabase db push --db-url "${DB_URL}" --include-all
  fi
else
  echo "WARNING: Skipping migrations (POSTGRES_PASSWORD unset or supabase-db not running)." >&2
fi

WEB_COMPOSE=(docker compose -f "${APP_DIR}/deploy/vps/docker-compose.web.yml" --env-file "${APP_DIR}/.env.production")

if [[ -n "${IMAGE_OVERRIDE}" ]]; then
  export ZTRACK_WEB_IMAGE="${IMAGE_OVERRIDE}"
  echo "==> Pulling prebuilt container image ${ZTRACK_WEB_IMAGE}..."
  "${WEB_COMPOSE[@]}" pull web
  "${WEB_COMPOSE[@]}" up -d --no-build web
else
  echo "==> Building and starting ztrack-web container..."
  "${WEB_COMPOSE[@]}" up -d --build web
fi

if [[ -f "${SUPABASE_DOCKER_DIR}/docker-compose.yml" ]]; then
  echo "==> Refreshing Supabase Auth & Edge Functions runtime..."
  if [[ -f "${APP_DIR}/deploy/vps/docker-compose.override.yml" && ! -L "${SUPABASE_DOCKER_DIR}/docker-compose.override.yml" ]]; then
    cp -f "${APP_DIR}/deploy/vps/docker-compose.override.yml" "${SUPABASE_DOCKER_DIR}/docker-compose.override.yml"
  fi
  cd "${SUPABASE_DOCKER_DIR}"
  docker compose -f docker-compose.yml -f docker-compose.override.yml up -d auth
  docker compose -f docker-compose.yml -f docker-compose.override.yml up -d --force-recreate functions
fi

if command -v nginx >/dev/null 2>&1; then
  echo "==> Validating and reloading aaPanel Nginx..."
  nginx -t
  nginx -s reload || systemctl reload nginx || /etc/init.d/nginx reload
fi

echo "==> Pruning unused Docker images..."
docker image prune -f >/dev/null 2>&1 || true

echo "==> Running post-deploy health checks..."
curl -fsS --max-time 10 "http://127.0.0.1:3080/healthz" >/dev/null
curl -fsS --max-time 10 -H "apikey: ${VITE_SUPABASE_PUBLISHABLE_KEY}" "http://127.0.0.1:8000/auth/v1/health" >/dev/null
site_html="$(curl -fsS --max-time 10 "https://ztrack.zkqy.in/")"
grep -qi "<title>" <<<"${site_html}"

echo "==> Deploy complete ($(git -C "${APP_DIR}" rev-parse --short HEAD 2>/dev/null || echo 'local'))."
