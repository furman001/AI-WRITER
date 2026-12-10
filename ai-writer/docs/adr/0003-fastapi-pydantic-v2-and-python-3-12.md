# ADR 0003: FastAPI, Pydantic v2 and Python 3.12

**Status:** Accepted

## Context
Strong fit for AI and document-processing libraries; typed request/response models; OpenAPI for free.

## Decision
Python 3.12 only (`requires-python >=3.12,<3.13`), FastAPI, Pydantic v2, pydantic-settings for typed configuration, structlog for structured logs.

## Consequences
Dependencies are pinned in `uv.lock`. Upgrading Python is a deliberate decision.
