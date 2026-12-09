# B17 — Deploy the backend

**When:** Day 3 (or right after B12 if you want paper trades piling up sooner) · **Owner:** backend · **Depends on:** B12 at minimum · **Checklist:** DEP-001

You need a small VM (2 GB RAM is enough) with Docker, and a domain or subdomain pointing at it, e.g. `api.longtaillab.xyz`.

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/01-Conventions.md §7, backend/docs/04-Config.md §1.

Goal: one command deploys Postgres, the backend and HTTPS on a VM.

Build:
1. backend/Dockerfile: multi-stage (node:22-slim), build context backend/, builds backend (the contract is inside backend/src), runs `node dist/main.js` as a non-root user, HEALTHCHECK on /api/health.
2. backend/docker-compose.prod.yml: postgres:16 (named volume, not exposed publicly), backend (env_file: .env.prod, depends_on a healthy postgres, restart unless-stopped), caddy:2 (ports 80/443, reverse proxy API_DOMAIN → backend:8080, with WebSocket support).
3. backend/deploy/Caddyfile using an {$API_DOMAIN} env var.
4. backend/.env.prod.example: every production variable, empty, with AUTO_MODE_ENABLED=false written in.
5. backend/DEPLOY.md: exact VM commands (install Docker, clone, cd backend, create .env.prod, `docker compose -f docker-compose.prod.yml up -d --build`, logs, update, backup with pg_dump).
6. A test DEP-001: backend/scripts/test-image.sh (run by gates only when DOCKER_IMAGE_TEST=1) that builds the image, starts it with a throwaway Postgres container, and gets 200 from /api/health.

Done when: DEP-001 passes when run, and gates are green. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- On the VM, follow `backend/DEPLOY.md`. Then `curl https://<API_DOMAIN>/api/health` shows `status`.
- Give Rahul the API URL for `NEXT_PUBLIC_LAB_API_URL` (B19), and add his deployed frontend origin to `WEB_ORIGIN` in `.env.prod`.
- Commit `B17`.
