# ADR 0015: English and Urdu interface with RTL from the start (D14)

**Status:** Accepted

## Context
Retrofitting right-to-left layout later is expensive.

## Decision
i18next with a language registry, locale JSON files with key-parity tests, typed keys, `<html lang/dir>` updated on change, persistence in localStorage, and CSS logical properties everywhere. Fonts bundled locally.

## Consequences
New UI must use logical utilities (ms/me/ps/pe/start/end), never left/right. Adding a language is a registry entry plus a locale file.
