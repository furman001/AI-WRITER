# ADR 0009: Private object storage behind a StorageAdapter (Phase 7)

**Status:** Accepted

## Context
User files are sensitive and storage credentials must stay server-side.

## Decision
Private bucket; the backend authorizes, then streams or issues short-lived signed URLs; server-generated keys `{owner_id}/{file_id}`; downloads as attachments.

## Consequences
The service-role key bypasses storage policies, so authorization is entirely the backend's responsibility.
