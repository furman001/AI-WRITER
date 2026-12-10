# ADR 0002: React + TypeScript + Vite single-page app with Tailwind and shadcn/ui-style components

**Status:** Accepted

## Context
The app sits behind login, so server-side rendering adds little. shadcn/ui copies components into the repository.

## Decision
React 19, Vite, Tailwind 4, hand-maintained shadcn-style components (Radix Slot, class-variance-authority, lucide), React Router, TanStack Query, React Hook Form + Zod.

## Consequences
No framework lock-in and full ownership of UI code. Components are maintained in-repo; `components.json` allows the shadcn CLI to add more later.
