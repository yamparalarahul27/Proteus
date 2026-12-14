# Deploy Long-Tail Lab

Use a fresh Ubuntu 24.04 VM with 2 GB of RAM and a sudo-capable login. Point the API hostname's DNS record at the VM and allow inbound TCP 80 and 443 for Caddy and SSH from your administration host. UDP 443 enables HTTP/3. Keep Postgres and the backend port private.

## 1. Add 2 GB of swap on the VM

The TypeScript image build can run out of RAM on the 2 GB VM. Create the swap file once on a fresh VM.

```sh
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
printf '/swapfile none swap sw 0 0\n' | sudo tee -a /etc/fstab >/dev/null
swapon --show
```

## 2. Install Docker and Compose on the VM

Use the Docker apt repository on Ubuntu. After adding your user to the Docker group, reconnect over SSH before running `docker` without `sudo`. [Docker Engine installation for Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

```sh
sudo apt-get update
sudo apt-get install -y ca-certificates curl git nano openssl cron
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && printf '%s' "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker cron
sudo usermod -aG docker "$USER"
```

Verify the installation after reconnecting.

```sh
docker compose version
docker info --format '{{.ServerVersion}}'
```

## 3. Clone the repo on the VM

```sh
cd "$HOME"
git clone https://github.com/yamparalarahul27/LongTail-Coingecko.git
cd LongTail-Coingecko/backend
```

## 4. Create `.env.prod` on the VM

Run this once. It sets the permissions, generates the Postgres password and admin token in the file, and comments out settings with backend defaults. The file guard prevents overwriting an existing deployment.

```sh
(
  set -euC
  umask 077
  postgres_password=$(openssl rand -hex 32)
  admin_token=$(openssl rand -hex 32)
  while IFS= read -r line; do
    case "$line" in
      POSTGRES_PASSWORD=) printf 'POSTGRES_PASSWORD=%s\n' "$postgres_password" ;;
      DATABASE_URL=) printf 'DATABASE_URL=postgres://ltl:%s@postgres:5432/ltl\n' "$postgres_password" ;;
      ADMIN_TOKEN=) printf 'ADMIN_TOKEN=%s\n' "$admin_token" ;;
      NODE_ENV=|PORT=|DATABASE_URL_TEST=|COINGECKO_BASE_URL=|CG_RATE_PER_MIN=|CG_PRICE_BATCH=|JUPITER_BASE_URL=|JUP_RATE_PER_SEC=|LOG_LEVEL=)
        printf '# %s\n' "$line" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < .env.prod.example > .env.prod
)
nano .env.prod
```

Fill `API_DOMAIN` with the DNS hostname alone, `WEB_ORIGIN` with the frontend's full origin (for example `https://longtaillab.xyz`), and set `COINGECKO_API_KEY`, `JUPITER_API_KEY`, and `SOLANA_RPC_URL`. Use single quotes around values containing Compose interpolation characters such as `$`. Compose sets `NODE_ENV=production` and `PORT=8080`. The generated `DATABASE_URL` uses the `postgres` service name and the same password as `POSTGRES_PASSWORD`.

Set `PROOF_WALLET_SECRET` to the funded proof wallet's JSON byte array to continue daily proofs. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` together to continue public notifications. Keep `AUTO_MODE_ENABLED=false` on the VM. See [the configuration reference](CONFIG.md#s1) for individual variables.

```sh
docker compose -f docker-compose.prod.yml config --quiet
```

## 5. Stop the laptop backend permanently

Stop the laptop backend with Ctrl-C if it runs in a terminal. Disable its service or startup job if one launches it. Leave the laptop PostgreSQL container running for the dump. Only one machine may run the scheduler, proofs and Telegram at a time, or proofs double-post and every Telegram message is sent twice.

## 6. Dump the laptop database and copy it to the VM

Use PostgreSQL 16 client tools on the laptop. Replace `ubuntu@api.example.com` with your VM SSH login. `pg_dump` prompts for the laptop database password.

```sh
vm=ubuntu@api.example.com
umask 077
pg_dump -h 127.0.0.1 -p 5434 -U ltl -W -d ltl -Fc -f "$HOME/ltl-cutover.dump" &&
  scp "$HOME/ltl-cutover.dump" "$vm:ltl-cutover.dump"
```

## 7. Start only Postgres on the VM and restore

Restore into the fresh VM database with the backend still stopped. The restore runs in one transaction and aborts on error.

```sh
cd "$HOME/LongTail-Coingecko/backend"
docker compose -f docker-compose.prod.yml up -d --wait postgres &&
  docker compose -f docker-compose.prod.yml exec -T postgres \
    pg_restore -U ltl -d ltl --no-owner --no-acl --exit-on-error --single-transaction \
    < "$HOME/ltl-cutover.dump"
```

Verify the restored settings before starting the scheduler. Proceed only after confirming `book_interval_hours = 4` and `kill_switch = false`.

```sh
docker compose -f docker-compose.prod.yml exec -T postgres \
  psql -X -U ltl -d ltl -v ON_ERROR_STOP=1 \
  -c "SELECT key, value FROM settings WHERE key IN ('book_interval_hours', 'kill_switch') ORDER BY key;"
```

## 8. Start Postgres, the backend and HTTPS

```sh
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
```

Once Caddy obtains a certificate, use your API hostname to verify the public health route and the admin block. Give the verified HTTPS base URL to the frontend owner for `NEXT_PUBLIC_LAB_API_URL`.

```sh
api_url=https://api.example.com
curl -fsS "$api_url/api/health"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$api_url/api/admin/kill-switch"
```

The second request should return `404`. Caddy forwards WebSocket upgrades to the backend on the public API hostname. [Caddy reverse proxy documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

## Admin requests over SSH

From the laptop, forward a local port to the backend's loopback port on the VM. Keep the tunnel running while you make admin requests.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18080:127.0.0.1:8080 ubuntu@api.example.com
```

In a second terminal running Bash, enter the admin token at the hidden prompt. This example turns on the kill switch, stopping new entries and triggering exits for open auto positions. Run it when you intend to take that action.

```bash
read -r -s -p 'Admin token: ' admin_token
printf '\n'
printf 'Authorization: Bearer %s\n' "$admin_token" | curl -fsS --header @- \
  --header 'Content-Type: application/json' --data '{"on":true}' \
  http://127.0.0.1:18080/api/admin/kill-switch
unset admin_token
```

## Logs and updates

```sh
cd "$HOME/LongTail-Coingecko/backend"
docker compose -f docker-compose.prod.yml logs --tail=100 -f postgres backend caddy
```

Before updating, run the backup command from the next section. Then pull the release and rebuild.

```sh
cd "$HOME/LongTail-Coingecko/backend"
git pull --ff-only
docker compose -f docker-compose.prod.yml pull postgres caddy
docker compose -f docker-compose.prod.yml build --pull backend
docker compose -f docker-compose.prod.yml up -d --wait
```

If a release also changes `deploy/Caddyfile`, recreate Caddy to load it.

```sh
docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate caddy
```

Caddyfile-only change: `git pull --ff-only`, then `docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate caddy` (the backend keeps running; a plain restart keeps the old single-file mount). Check: `curl -s -H 'Accept-Encoding: gzip' -o /dev/null -w '%{size_download}\n' https://<API_DOMAIN>/api/screener` should be a small fraction of the uncompressed size.

## Daily PostgreSQL backups

On the VM, install this script and cron entry under the same user that runs Compose. The dump runs inside the Postgres container, so it needs no public port. The script publishes a dump only after `pg_dump` succeeds, then removes dumps at least seven days old.

```sh
install -d -m 700 "$HOME/.local/bin" "$HOME/ltl-backups"
cat > "$HOME/.local/bin/ltl-pg-backup" <<'EOF'
#!/bin/sh
set -eu
umask 077
cd "$HOME/LongTail-Coingecko/backend"
backup_dir="$HOME/ltl-backups"
tmp=$(mktemp "$backup_dir/.ltl-XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U ltl -d ltl -Fc > "$tmp"
mv -- "$tmp" "$backup_dir/ltl-$(date -u +%F).dump"
find "$backup_dir" -maxdepth 1 -type f -name 'ltl-????-??-??.dump' -mtime +6 -delete
EOF
chmod 700 "$HOME/.local/bin/ltl-pg-backup"
"$HOME/.local/bin/ltl-pg-backup"
crontab -e
```

Add this line to run the backup daily at 03:00 VM time.

```cron
0 3 * * * "$HOME/.local/bin/ltl-pg-backup"
```
