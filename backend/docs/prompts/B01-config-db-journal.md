# B01 — Config, database, migrations, journal

**When:** Day 1 · **Owner:** backend · **Depends on:** B00 · **Checklist:** CFG-001…005, DB-001…002, JRN-001…003

## Prompt

```text
Read AGENTS.md, backend/AGENTS.md, backend/docs/WORKING-AGREEMENT.md, backend/docs/01-Conventions.md, backend/docs/04-Config.md (all), backend/docs/02-Data-Models.md §1 and §4, and backend/docs/06-Strategies-and-Risk.md §3 (book params only).

Goal: typed config, a migrated and seeded database, and the append-only journal.

Build:
1. backend/src/config/env.ts: zod schema for every env var in backend/docs/04-Config.md §1, with the exact defaults and required rules. loadEnv(source = process.env) returns a typed Env or throws ConfigError naming the variable (never its value).
2. backend/src/config/settings.ts: a typed Settings object for every key in backend/docs/04-Config.md §2 with defaults; seedSettings(db) inserts defaults ON CONFLICT DO NOTHING; getSettings(db) reads, validates types with zod, and returns Settings. setSetting(db, key, value) updates value and updated_at.
3. backend/src/lib/errors.ts: ConfigError, ExternalDataError, ExecuteTimeoutError, RiskRejectError (with code), NotFoundError, AuthError.
4. backend/migrations/001_init.sql: exactly the SQL in backend/docs/02-Data-Models.md §1.
5. backend/src/db/pool.ts (pg Pool, withTransaction(fn) helper) and db/migrate.ts (applies migrations/*.sql in name order inside a transaction each, records them in schema_migrations; idempotent).
6. backend/src/db/seed.ts: seeds the three books (ids calm-rise, steady-climber, trending-control; live_mode 'off'; params exactly from backend/docs/06 §3.1–3.3) and settings. ON CONFLICT DO NOTHING.
7. backend/src/journal/journal.ts: append(client, { kind, book_id?, position_id?, payload }) using the caller's transaction client; a sanitizer that throws if any payload key (deep) is secret, token, signed_transaction or private_key; listJournal(db, {fromSeq, limit}); rowsForDay(db, day).
8. test/support/db.ts: connects to DATABASE_URL_TEST, migrates once per run, and truncates all tables (RESTART IDENTITY CASCADE) in beforeEach.

TDD, in this order: CFG-001, CFG-002, CFG-003 (unit), then DB-001, CFG-004, CFG-005, DB-002, JRN-001, JRN-002 (integration), JRN-003 (unit). Name each test with its ID. RED, then GREEN, then refactor.

Out of scope: any external client, any job.

Done when: all listed IDs pass and `npm --prefix backend run gates` is green. Update backend/CONFIG.md if you changed anything. Update backend/docs/WORKING-AGREEMENT.md as backend/AGENTS.md says, then give the final message per backend/AGENTS.md.
```

## You check
- `psql postgres://ltl:ltl@127.0.0.1:5434/ltl_test -c '\dt'` lists the tables after the tests.
- Commit `B01`.
