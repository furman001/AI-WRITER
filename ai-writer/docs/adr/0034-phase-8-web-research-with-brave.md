# ADR 0034: Web research with Brave Search (D6)

Status: accepted

## Decision
- **Provider (D6)**: Brave Search API, chosen by the owner after comparing Brave, Tavily and Gemini's Google Search grounding. Brave returns plain results (title, link, snippet), so the app can show every source for inspection. At the time of writing Brave's page lists Search at $5 per 1,000 requests with $5 of credit each month. Prices change: check the Brave dashboard.
- **Interface**: `SearchProvider` in `infrastructure/search` (like `AiProvider`), so another provider can be added without touching the module. `SEARCH_PROVIDER=demo` returns canned results for trying the panel without a key. No new package: the adapter uses `httpx`.
- **Key**: `BRAVE_API_KEY` in `backend/.env` only. It is sent in a request header, never in the address, never to the browser, never logged.
- **Routes** (both `user_scoped`, signed-in only, no database, no schema change):
  - `POST /api/v1/research/search` `{query}` returns up to `SEARCH_MAX_RESULTS` (default 10) results `{title, url, snippet, site}`. Query 1-300 characters. Per-user limit `SEARCH_REQUESTS_PER_MINUTE` (default 10). 503 when no key is set.
  - `POST /api/v1/research/answer` `{question, sources[1..10]}` asks Gemini for a short answer from the selected results. It shares the per-user AI limit with the writing tools.
- **Manual only**: nothing is searched or sent unless the owner presses a button. The answer is a draft; the document changes only when the owner presses Insert, after a version copy is saved (same as AI suggestions).
- **Consent**: before an answer is requested the panel says that the question and the titles, links and snippets of the selected results go to Google Gemini, and that the document is not sent.
- **What the server never does**: it does not open the pages in the results (no server-side fetching of result addresses, so no request-forgery risk). Only Brave's titles, links and snippets are read. Tags are stripped from them, only `http` and `https` addresses are kept, and lengths are capped.
- **Untrusted text**: snippets are treated as data. The answer instructions say to ignore commands inside them and to answer only from them. After the model answers, the server removes any citation number that does not match a selected source, so an invented source number cannot reach the document. The browser shows the answer as plain text.
- **Document actions** (browser, Tiptap): Insert link (title as a link at the cursor), Add to sources (a numbered "Sources" list at the end of the document, one entry per page, no duplicates, cursor not moved), Insert answer (paragraphs after the current block; the cited pages are added to the Sources list and the citation numbers are rewritten to match it).
- **Logs**: counts, provider name, status codes and timings only. Never the query, the question, the snippets, titles, addresses or the answer.

## Limits (known)
- Only the snippet is used: the answer cannot know more than Brave's short description of each page. Pages are not read.
- The AI answer can be wrong or incomplete even with sources; the panel says so.
- Brave's usage limit and cost are not enforced by this app (only a per-user request limit): check the Brave dashboard.
- Results use Brave's default region and language (no setting yet).
- The Sources list is found by its heading ("Sources" / "ذرائع", in the language of the interface) at the end of the document. If it is renamed or text is added after it, a new list is started.
- Not done: saved research notes, projects, outlines, a glossary, reading full pages, a second provider. Those stay in the later Phase 8 parts.
- Tested here with a fake provider and a fake HTTP transport for Brave. **Not tested against the real Brave service or real Gemini.**
