# Lean VPS Deployment Guide (Self-Hosted Supabase + Ztrack Web)

Designed for an **8 GB RAM / 4 CPU / 200 GB NVMe** VPS running only the **6 Supabase containers Ztrack actually uses** (`db`, `kong`, `auth`, `rest`, `storage`, `functions`) behind **Caddy** HTTPS.

## 1. Server Baseline (Ubuntu / Debian)
1. Enable a 4 GB swap file on NVMe as an OOM safety net:
   ```bash
   sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```
2. Allow only SSH (`22`), HTTP (`80`), and HTTPS (`443`) in UFW:
   ```bash
   sudo ufw allow 22/tcp 80/tcp 443/tcp && sudo ufw enable
   ```
3. Install Docker Engine + Compose plugin, Node.js (`.nvmrc`), Caddy, and `rclone`.

## 2. Pull Supabase Docker & Apply Lean Override
1. Fetch Supabase's official `docker` folder into `/opt/supabase/docker` (pin to a release tag).
2. Copy `/opt/supabase/docker/.env.example` to `/opt/supabase/docker/.env`, generate strong keys (`POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `VAULT_ENC_KEY`, `PG_META_CRYPTO_KEY`), and merge settings from [`env.vps.example`](./env.vps.example).
3. Copy [`docker-compose.override.yml`](./docker-compose.override.yml) into `/opt/supabase/docker/docker-compose.override.yml`.
4. Start the 6 lean core containers:
   ```bash
   cd /opt/supabase/docker
   docker compose -f docker-compose.yml -f docker-compose.override.yml up -d
   ```

## 3. Push Ztrack Migrations & Bootstrap First Admin
From `/opt/ztrack` (with Node + project dependencies installed):
```bash
npx supabase db push --db-url "postgresql://postgres:${POSTGRES_PASSWORD}@127.0.0.1:5432/postgres"
```
Bootstrap your first platform operator (never commits secrets or prints passwords):
```bash
SUPABASE_URL="http://127.0.0.1:8000" \
SUPABASE_SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY}" \
node scripts/bootstrap-admin.mjs admin@your-domain.com "Platform Admin"
```

## 4. Build Web Bundle & Start Caddy
```bash
cd /opt/ztrack
VITE_SUPABASE_URL="https://${APP_DOMAIN}" \
VITE_SUPABASE_PUBLISHABLE_KEY="${ANON_KEY}" \
npm ci && npm run build
```
Install [`Caddyfile`](./Caddyfile) at `/etc/caddy/Caddyfile` with your domain and restart Caddy (`sudo systemctl reload caddy`).

## 5. Schedule Daily Off-VPS Backups
Configure `rclone config` for Backblaze B2 or Cloudflare R2, test [`backup.sh`](./backup.sh), and add to cron:
```cron
15 3 * * * RCLONE_REMOTE=b2:ztrack-backups /opt/ztrack/deploy/vps/backup.sh >> /var/log/ztrack-backup.log 2>&1
```

## 6. Inspecting Studio Safely (On Demand Only)
Never expose Studio publicly. When needed, start it transiently and tunnel over SSH:
```bash
cd /opt/supabase/docker
docker compose -f docker-compose.yml -f docker-compose.override.yml --profile admin up -d studio meta
# From your laptop: ssh -N -L 8000:127.0.0.1:8000 user@your-vps
# Open http://localhost:8000, then stop Studio when done:
docker compose -f docker-compose.yml -f docker-compose.override.yml --profile admin stop studio meta
```
