# ADR 0019: TypeScript pinned to the 6.x line

**Status:** Accepted

## Context
TypeScript 7 was current at generation time but typescript-eslint did not yet support it (ESLint failed to start).

## Decision
`typescript@~6.0` in `package.json`. Revisit when typescript-eslint supports TypeScript 7.

## Consequences
Linting works; the upgrade is a tracked, reversible change.
