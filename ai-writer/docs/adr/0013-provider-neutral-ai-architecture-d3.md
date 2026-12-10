# ADR 0013: Provider-neutral AI architecture (D3)

**Status:** Accepted

## Context
The AI provider is not decided and may change or multiply.

## Decision
A thin `LLMProvider` interface and neutral request/response types; one adapter file per provider using official SDKs; versioned prompt files; Pydantic-validated structured output; AI output is a proposal. No provider or key is required in Phase 1.

## Consequences
LiteLLM was considered and not adopted (extra dependency). Revisit if many providers are needed.
