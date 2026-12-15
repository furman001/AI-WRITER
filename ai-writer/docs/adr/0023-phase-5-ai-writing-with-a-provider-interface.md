# ADR 0023: Phase 5 AI writing with a provider interface (D3)

**Status:** Accepted

## Context
The owner chose Google Gemini (free API key) for now and Anthropic Claude later, with these first
actions: improve/rewrite, summarize, translate English to Urdu and Urdu to English, and continue
writing. Nothing may be applied without the person accepting it.

## Decision
- `app/infrastructure/ai`: an `AiProvider` protocol (`generate(system, prompt) -> str`) with
  `GeminiProvider` (REST `generateContent`, key in the `x-goog-api-key` header) and `DemoProvider`
  (canned text, for trying the screens without a key). The provider is chosen by `AI_PROVIDER`
  in `backend/.env`; the model by `GEMINI_MODEL`. Adding Anthropic later means one new adapter.
- One route, `POST /api/v1/ai/transform` (`user_scoped`): body `{action, text}`, answer
  `{action, suggestion}`. Nothing is stored. The text limit and a per-user rate limit (in memory,
  per process) are settings. Provider failures are `502 UPSTREAM_ERROR`; a missing key is
  `503 SERVICE_UNAVAILABLE`; the rate limit is `429 RATE_LIMITED`.
- The document text is wrapped in markers and the system prompt tells the model to treat it as
  material, not instructions (a mitigation, not a guarantee, against prompt injection).
- The API key exists only in the backend environment. It is never sent to the browser, never
  logged and never in URLs. Logs contain action, sizes and timing, never text.
- The editor shows the suggestion in a panel. Replace/Insert applies it only if the text it was
  based on is unchanged; Discard drops it. Applying goes through the normal autosave.
- `httpx` moved from a development to a runtime dependency (it calls the provider).

## Consequences
No streaming, usage metering or history yet (the roadmap keeps them open). The in-memory rate
limit resets on restart and is per process. On Gemini's free tier Google may use submitted
content to improve its products (check Google's current terms): avoid sensitive documents until a
paid/other provider is used.
