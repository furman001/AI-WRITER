# ADR 0001: Modular monolith

**Status:** Accepted

## Context
A solo developer needs something simple to build, test, deploy and debug, but the product will grow to many domains and possibly SaaS.

## Decision
One FastAPI application and one database with domain modules and a layered dependency rule (api -> modules -> infrastructure -> core), checked by an automated test. A worker process will reuse the same code later.

## Consequences
One deployable unit and easy refactoring. Module boundaries must be respected by discipline and by the architecture test, not by network separation. Modules can be extracted later if measured load requires it.
