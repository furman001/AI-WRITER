# ADR 0016: Uniform JSON envelopes with runtime validation on the client

**Status:** Accepted

## Context
Clients need predictable success and error shapes; TypeScript types alone do not protect against drift.

## Decision
`{data, meta}` and `{error}` envelopes on the backend; Zod validation of every response in the frontend client; errors map to stable codes and localised messages.

## Consequences
Small duplication between backend schemas and frontend Zod schemas now; generating the client from OpenAPI is planned in Phase 3.
