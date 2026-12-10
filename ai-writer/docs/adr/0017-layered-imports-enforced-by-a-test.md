# ADR 0017: Layered imports enforced by a test

**Status:** Accepted

## Context
Architecture rules decay unless they are checked.

## Decision
`tests/test_architecture.py` parses imports and fails when a layer imports upward or a module imports another module.

## Consequences
Fast, dependency-free alternative to import-linter; may be replaced if rules grow complex.
