# ADR 0010: PostgreSQL-backed job queue (D2)

**Status:** Accepted

## Context
Celery is synchronous and needs Redis; the initial workload is small.

## Decision
A `jobs` table with `FOR UPDATE SKIP LOCKED` claiming, leases, retries with backoff and idempotency keys, run by a separate worker process, behind a `JobQueue` interface.

## Consequences
No extra infrastructure now. Throughput is limited compared with Redis, which is acceptable until SaaS scale (swap behind the interface).
