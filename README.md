# Switchboard

**Switchboard** is a full-stack feature flag management and evaluation platform designed to separate code deployments from feature releases. It lets engineering teams toggle features in real time, target specific users or attribute segments, and roll out changes gradually without redeploying services.

Built by **Krish Jain** · **Stack:** FastAPI · PostgreSQL · Redis · React (Vite) · Docker · GitHub Actions

**Live Interactive Demo:** https://krixshjain.github.io/Switchboard/ *(runs the Switchboard evaluation engine in-browser using `localStorage`; run locally with Docker for the full FastAPI + PostgreSQL + Redis backend)*

---

## Why I built Switchboard

Deploying code to production should not automatically expose unfinished or risky features to every user. I built Switchboard so a team can ship code behind a flag in an `OFF` state, verify it with internal QA accounts, open it to a targeted group or small percentage of traffic, watch application health, and either ramp up to 100% or flip the kill switch immediately—all without touching deployments or rolling back containers.

To make it practical on a real request path, Switchboard is engineered around **cache-first evaluation**: SDK calls hit Redis before touching PostgreSQL, while still failing open to the database if Redis goes down.

---

## Core Capabilities

* **Dashboard UI:** Create, search, edit, toggle, and delete feature flags from a React interface.
* **Layered Targeting:** Kill switch, explicit always-on user IDs, attribute rules (`equals`, `not_equals`, `in`, `not_in`, `gt`, `lt`), and percentage rollouts.
* **Live Evaluation Tester:** Preview how any user ID and attribute payload evaluates—including their deterministic hash bucket—directly inside the dashboard.
* **Audit Log:** Automatic history tracking every flag creation, edit, rollout change, and toggle with timestamps.
* **Batch Evaluation:** Fetch multiple flag decisions for a user in a single API call on app startup.
* **Health Monitoring:** `/health` endpoint reporting live PostgreSQL and Redis connectivity (`ok` vs `degraded`).
* **Zero-Dependency Python SDK:** Lightweight `FlagClient` (`sdk/python/switchboard.py`) with a local TTL cache and fail-safe defaults.

---

## System Architecture

```mermaid
flowchart TB
    UI[React Dashboard<br/>Manage flags, rules &amp; audit logs] --> API[FastAPI Backend]
    SDK[Application / Switchboard Python SDK<br/>Evaluate flags in real time] --> API
    API -->|1. Read hot cache| Redis[(Redis<br/>Definitions &amp; eval cache)]
    API -->|2. Fallback / writes| PG[(PostgreSQL<br/>Source of truth &amp; audit log)]
```

The backend follows a strict separation of concerns so business logic remains isolated from I/O:

| Layer | Location | Responsibility |
|---|---|---|
| **Routers** | `backend/app/routers/` | HTTP parsing, schema validation, status codes |
| **Services** | `backend/app/services/` | Flag lifecycle, versioning, cache coordination |
| **Engine** | `backend/app/services/engine.py` | Pure evaluation logic and deterministic bucketing (no I/O) |
| **Repositories** | `backend/app/repositories/` | PostgreSQL queries and audit persistence |
| **Cache** | `backend/app/cache.py` | Redis key management, optimistic guards, fail-open handling |

---

## How Evaluation Works

Every call to `/api/v1/evaluate` follows a two-tier Redis lookup before falling back to PostgreSQL:

```mermaid
flowchart LR
    Req([Evaluate Request]) --> ECache[1. Per-user eval cache]
    ECache -- hit --> Done([Return cached result])
    ECache -- miss --> FCache[2. Flag-definition cache]
    FCache -- hit --> Eval[4. Run pure engine]
    FCache -- miss --> DB[(3. Read PostgreSQL<br/>&amp; warm cache)]
    DB --> Eval
    Eval -- store with TTL --> ECache
    Eval --> Done
```

### Evaluation Precedence

For any evaluation request, Switchboard resolves the result in order:

1. **Kill Switch (`FLAG_DISABLED`)** — If `enabled` is `false`, returns `false` immediately.
2. **Explicit User Targeting (`TARGETED_USER`)** — If `user_id` is in `targeted_users`, returns `true`.
3. **Attribute Rules (`RULE_MATCH`)** — Evaluates rules sequentially against user attributes (`equals`, `not_equals`, `in`, `not_in`, `gt`, `lt`).
4. **Percentage Rollout (`ROLLOUT_INCLUDED` / `ROLLOUT_EXCLUDED`)** — Assigns a deterministic bucket from `0` to `99`:

```text
bucket  = int(MD5(f"{flag_key}:{user_id}"), 16) % 100
enabled = bucket < rollout_percentage
```

* **Consistent per user:** Refreshing or hitting another backend worker produces the exact same bucket.
* **Monotonic ramp-up:** Increasing rollout from `20%` to `50%` only adds users; previously included users remain enabled.
* **Flag isolation:** Including `flag_key` in the hash prevents the same slice of users from falling into every experiment.
* **Fast hashing:** MD5 (`usedforsecurity=False`) is used purely for uniform distribution and speed, not cryptography.

---

## Caching & Reliability Design

Several edge cases shaped the caching and persistence layer:

* **O(1) Cache Invalidation via Flag Versioning:** Rather than running `SCAN` + `DEL` across millions of per-user keys on every toggle, each evaluation key embeds the flag version (`eval:{key}:v{version}:{user_id}:{attr_hash}`). Updating a flag increments its version, instantly making older cached evaluations unreachable until TTL expiry.
* **Preventing Stale Cache Overwrites:** On a cache miss followed by a concurrent admin update, `set_flag` uses Redis `WATCH` on `flagver:{key}` so a slower request cannot overwrite a newer flag definition with stale data (verified by `test_stale_snapshot_does_not_overwrite_newer_version`).
* **Negative Caching for Missing Flags:** Requests for nonexistent flag keys set a short-lived `flagmiss:{key}` entry (default `10s`) to shield PostgreSQL from repeated typos or misconfigured clients, and creating a flag clears that entry immediately (`test_flag_created_after_negative_cache_is_visible_immediately`).
* **Fail-Open Redis Fallback:** Redis calls use a `250 ms` socket timeout (`REDIS_SOCKET_TIMEOUT_SECONDS=0.25`). On failure, Switchboard enters a `5 s` cooldown (`REDIS_COOLDOWN_SECONDS=5`), falls back cleanly to PostgreSQL, and reports `degraded` on `/health` (`test_redis_outage_falls_back_to_postgres`).
* **Safe Rule & Concurrency Handling:** Non-numeric inputs to `gt`/`lt` evaluate safely to `false` instead of raising (`test_rule_operators`), SQLAlchemy uses `pool_pre_ping=True` with connection recycling, and duplicate flag keys return `409 Conflict` (`test_duplicate_key_returns_409`).

---

## Getting Started

### Option 1: Run the Full Stack with Docker (Recommended)

```bash
docker compose up --build
```

Once the services are healthy, optionally seed sample flags (`new-checkout`, `dark-mode`, `upi-autopay`, `ai-recommendations`):

```bash
pip install httpx
python backend/scripts/seed.py
```

* **Switchboard Dashboard:** `http://localhost:3000`
* **API Documentation (Swagger UI):** `http://localhost:8000/docs`

### Option 2: Run Locally for Development

Start PostgreSQL and Redis with Docker:

```bash
docker compose up -d postgres redis
```

Start the FastAPI backend:

```bash
cd backend
python -m venv .venv
# Linux / macOS: source .venv/bin/activate
# Windows (PowerShell): .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

Start the React frontend in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

* **Dev Dashboard:** `http://localhost:5173`
* **Backend API:** `http://localhost:8000`

---

## Testing & Benchmarking

### Automated Test Suite

The backend includes 50 test cases across unit, cache, and API tests (`test_engine.py`, `test_cache.py`, `test_flags_api.py`, `test_evaluate_api.py`).

Run locally with SQLite + `fakeredis` (no external services required):

```bash
cd backend
pytest
```

Run against live PostgreSQL and Redis (matching CI):

```bash
cd backend
DATABASE_URL=postgresql+psycopg://flags:flags@localhost:5432/flags \
TEST_REDIS_URL=redis://localhost:6379/1 \
pytest
```

### Latency Benchmark

With the backend, PostgreSQL, and Redis running, you can measure end-to-end HTTP evaluation latency across all three paths (`postgres` with Redis flushed, `def-cache` with flag definitions cached, and `eval-cache` with per-user results cached):

```bash
python backend/scripts/benchmark.py
```

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/flags` | List all flags |
| `POST` | `/api/v1/flags` | Create a new flag |
| `GET` | `/api/v1/flags/{key}` | Fetch a single flag by key |
| `PATCH` | `/api/v1/flags/{key}` | Update flag config (increments version on change) |
| `POST` | `/api/v1/flags/{key}/toggle` | Flip the flag kill switch |
| `DELETE` | `/api/v1/flags/{key}` | Delete a flag |
| `GET` | `/api/v1/evaluate?flag_key=&user_id=` | Evaluate a flag without attributes |
| `POST` | `/api/v1/evaluate` | Evaluate a flag with user attributes |
| `POST` | `/api/v1/evaluate/batch` | Batch-evaluate multiple flags for one user |
| `GET` | `/api/v1/audit?flag_key=` | Fetch change audit history |
| `GET` | `/health` | Check PostgreSQL and Redis health |

Example evaluation request:

```bash
curl -X POST http://localhost:8000/api/v1/evaluate \
  -H "Content-Type: application/json" \
  -d '{"flag_key":"upi-autopay","user_id":"user_42","attributes":{"country":"IN"}}'
```

```json
{
  "flag_key": "upi-autopay",
  "user_id": "user_42",
  "enabled": true,
  "reason": "RULE_MATCH",
  "bucket": null,
  "flag_version": 1,
  "cached": false
}
```

### Python SDK (`sdk/python/switchboard.py`)

The Python client uses only the standard library, caches results locally for a configurable TTL, and returns `default` if the Switchboard server is unreachable:

```python
from switchboard import FlagClient

flags = FlagClient("http://localhost:8000")
if flags.is_enabled("new-checkout", user_id="user_42", attributes={"country": "IN"}):
    ...
```

---

## CI/CD Pipeline

`.github/workflows/ci.yml` automates checks on every push to `main` and pull request:

1. **Backend:** Runs `ruff check .`, `ruff format --check .`, and `pytest` against PostgreSQL 16 and Redis 7 service containers.
2. **Frontend:** Installs dependencies with `npm ci` and verifies the production Vite build (`npm run build`).
3. **Integration:** Boots the full Docker Compose stack, runs `/health`, seeds flags, and verifies `/api/v1/evaluate` through `nginx`.
4. **Publish:** On `main`, builds and pushes backend and frontend images to GitHub Container Registry (`ghcr.io`).

`.github/workflows/pages.yml` also builds the dashboard in browser-demo mode (`VITE_DEMO_MODE=true`) and deploys it to GitHub Pages on pushes to `main`.

---

## Project Structure

```text
backend/
  app/
    routers/        FastAPI route handlers
    services/       Evaluation engine & flag management logic
    repositories/   PostgreSQL persistence & audit queries
    cache.py        Redis cache, versioned keys, fail-open logic
    config.py       Pydantic environment settings
    models.py       SQLAlchemy ORM models
    schemas.py      Pydantic request/response schemas
  tests/            Unit, cache, and API tests
  scripts/          Demo data seeder & latency benchmark
frontend/           React + Vite dashboard served via nginx
sdk/python/         Dependency-free Switchboard Python SDK
docker-compose.yml  Local multi-service stack
.github/workflows/  GitHub Actions CI/CD workflow
```

## Roadmap

* Environment-scoped API keys (`dev` / `staging` / `prod`)
* Server-Sent Events (SSE) for instant SDK cache invalidation
* Multivariate flag variants (A/B/C testing)
* Alembic database migrations

## License

MIT License — Copyright (c) 2026 Krish Jain. See [LICENSE](LICENSE).
