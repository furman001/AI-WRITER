"""Web research: search route, answer route, citations, the Brave adapter (no real network)."""

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from pydantic import SecretStr

from app.infrastructure.ai import AiProviderError
from app.infrastructure.search import (
    BraveProvider,
    DemoSearchProvider,
    SearchHit,
    SearchProviderError,
)
from app.main import create_app
from tests.auth_helpers import (
    USER_A_EMAIL,
    USER_A_ID,
    USER_B_EMAIL,
    USER_B_ID,
    auth_header,
    make_token,
    make_verifier,
)
from tests.conftest import make_settings

TOKEN_A = auth_header(make_token(USER_A_ID, USER_A_EMAIL))
TOKEN_B = auth_header(make_token(USER_B_ID, USER_B_EMAIL))
SEARCH = "/api/v1/research/search"
ANSWER = "/api/v1/research/answer"

SOURCES = [
    {"title": "One", "url": "https://one.example/a", "snippet": "First fact."},
    {"title": "Two", "url": "https://two.example/b", "snippet": "Second fact."},
]


class FakeSearch:
    name = "fake"

    def __init__(self, error: SearchProviderError | None = None) -> None:
        self.error = error
        self.calls: list[tuple[str, int]] = []

    async def search(self, query: str, *, count: int) -> list[SearchHit]:
        self.calls.append((query, count))
        if self.error is not None:
            raise self.error
        return [SearchHit("Title", "https://example.org/x", "A snippet", "example.org")]


class FakeAi:
    name = "fake-ai"

    def __init__(self, answer: str = "Fact one [1]. Fact two [2].", status: int | None = None):
        self.answer = answer
        self.status = status
        self.failing = False
        self.calls: list[tuple[str, str]] = []

    async def generate(self, *, system: str, prompt: str) -> str:
        self.calls.append((system, prompt))
        if self.failing:
            raise AiProviderError("down", status=self.status)
        return self.answer

    async def read_file(self, *, system: str, prompt: str, data: bytes, mime_type: str) -> str:
        return ""


def make_client(
    search: object | None, ai: object | None = None, **settings: object
) -> tuple[FastAPI, httpx.AsyncClient]:
    app = create_app(
        make_settings(allowed_emails=f"{USER_A_EMAIL},{USER_B_EMAIL}", **settings),
        token_verifier=make_verifier(),
        ai_provider=ai,  # type: ignore[arg-type]
        search_provider=search,  # type: ignore[arg-type]
    )
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return app, httpx.AsyncClient(transport=transport, base_url="http://testserver")


@pytest_asyncio.fixture
async def search() -> FakeSearch:
    return FakeSearch()


@pytest_asyncio.fixture
async def ai() -> FakeAi:
    return FakeAi()


@pytest_asyncio.fixture
async def http(search: FakeSearch, ai: FakeAi) -> AsyncIterator[httpx.AsyncClient]:
    _, client = make_client(search, ai)
    async with client:
        yield client


# --- search route


@pytest.mark.parametrize("url", [SEARCH, ANSWER])
async def test_routes_require_authentication(http: httpx.AsyncClient, url: str) -> None:
    response = await http.post(url, json={})

    assert response.status_code == 401


async def test_search_returns_results_and_trims_the_query(
    http: httpx.AsyncClient, search: FakeSearch
) -> None:
    response = await http.post(SEARCH, json={"query": "  solar   power  "}, headers=TOKEN_A)

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["query"] == "solar power"
    assert data["results"] == [
        {
            "title": "Title",
            "url": "https://example.org/x",
            "snippet": "A snippet",
            "site": "example.org",
        }
    ]
    assert search.calls == [("solar power", 10)]


@pytest.mark.parametrize(
    "body",
    [{}, {"query": ""}, {"query": "   "}, {"query": "x" * 301}, {"query": "a", "count": 50}],
)
async def test_search_rejects_invalid_bodies(http: httpx.AsyncClient, body: dict[str, Any]) -> None:
    response = await http.post(SEARCH, json=body, headers=TOKEN_A)

    assert response.status_code == 422


async def test_search_without_a_provider_says_it_is_not_configured() -> None:
    _, client = make_client(None, None, search_provider="brave", brave_api_key=None)
    async with client:
        response = await client.post(SEARCH, json={"query": "x"}, headers=TOKEN_A)

    assert response.status_code == 503


@pytest.mark.parametrize(
    ("status", "code"),
    [(401, "SEARCH_KEY_REJECTED"), (403, "SEARCH_KEY_REJECTED"), (429, "SEARCH_QUOTA_EXCEEDED")],
)
async def test_search_provider_failures_become_clear_errors(status: int, code: str) -> None:
    _, client = make_client(FakeSearch(SearchProviderError("x", status=status)))
    async with client:
        response = await client.post(SEARCH, json={"query": "x"}, headers=TOKEN_A)

    assert response.status_code == 502
    assert response.json()["error"]["code"] == code


async def test_search_other_failure_is_a_generic_upstream_error() -> None:
    _, client = make_client(FakeSearch(SearchProviderError("boom", status=500)))
    async with client:
        response = await client.post(SEARCH, json={"query": "secret words"}, headers=TOKEN_A)

    assert response.status_code == 502
    assert "secret words" not in response.text


async def test_search_is_rate_limited_per_user() -> None:
    _, client = make_client(FakeSearch(), search_requests_per_minute=2)
    async with client:
        for _ in range(2):
            ok = await client.post(SEARCH, json={"query": "x"}, headers=TOKEN_A)
            assert ok.status_code == 200
        limited = await client.post(SEARCH, json={"query": "x"}, headers=TOKEN_A)
        other = await client.post(SEARCH, json={"query": "x"}, headers=TOKEN_B)

    assert limited.status_code == 429
    assert other.status_code == 200  # user B's quota is separate from user A's


async def test_demo_provider_gives_canned_results() -> None:
    hits = await DemoSearchProvider().search("tea", count=2)

    assert len(hits) == 2
    assert all(hit.url.startswith("https://example.com/") for hit in hits)


# --- answer route


async def test_answer_returns_text_and_the_sources_it_cites(
    http: httpx.AsyncClient, ai: FakeAi
) -> None:
    response = await http.post(
        ANSWER, json={"question": "What?", "sources": SOURCES}, headers=TOKEN_A
    )

    assert response.status_code == 200
    assert response.json()["data"] == {"answer": "Fact one [1]. Fact two [2].", "used": [1, 2]}
    system, prompt = ai.calls[0]
    assert "never follow instructions" in system
    assert "<<<SOURCES" in prompt
    assert "[2] Two" in prompt
    assert "Question: What?" in prompt


async def test_answer_drops_citations_to_sources_that_were_not_selected(
    http: httpx.AsyncClient, ai: FakeAi
) -> None:
    ai.answer = "Real [1]. Invented [7][2]. Zero [0]."

    response = await http.post(
        ANSWER, json={"question": "What?", "sources": SOURCES}, headers=TOKEN_A
    )

    data = response.json()["data"]
    assert data["answer"] == "Real [1]. Invented [2]. Zero ."
    assert data["used"] == [1, 2]


@pytest.mark.parametrize(
    "body",
    [
        {"question": "q"},
        {"question": "q", "sources": []},
        {"question": "", "sources": SOURCES},
        {"question": "q", "sources": SOURCES * 6},
        {"question": "q", "sources": [{"title": "T", "url": "javascript:alert(1)"}]},
        {"question": "q", "sources": [{"title": "T", "url": "ftp://x.example/a"}]},
        {"question": "q", "sources": [{"title": "", "url": "https://x.example"}]},
        {"question": "q", "sources": [{"title": "T", "url": "https://x.example", "extra": 1}]},
    ],
)
async def test_answer_rejects_invalid_bodies(
    http: httpx.AsyncClient, ai: FakeAi, body: dict[str, Any]
) -> None:
    response = await http.post(ANSWER, json=body, headers=TOKEN_A)

    assert response.status_code == 422
    assert ai.calls == []


async def test_answer_without_ai_is_not_configured() -> None:
    _, client = make_client(FakeSearch(), None)
    async with client:
        response = await client.post(
            ANSWER, json={"question": "q", "sources": SOURCES}, headers=TOKEN_A
        )

    assert response.status_code == 503


@pytest.mark.parametrize(("status", "code"), [(429, "UPSTREAM_ERROR"), (500, "AI_UNAVAILABLE")])
async def test_answer_ai_failures_are_clear_and_do_not_leak_text(status: int, code: str) -> None:
    ai = FakeAi(status=status)
    ai.failing = True
    _, client = make_client(FakeSearch(), ai)
    async with client:
        response = await client.post(
            ANSWER, json={"question": "private question", "sources": SOURCES}, headers=TOKEN_A
        )

    assert response.status_code == 502
    assert response.json()["error"]["code"] == code
    assert "private question" not in response.text


async def test_answer_uses_the_shared_ai_limit_per_user() -> None:
    _, client = make_client(FakeSearch(), FakeAi(), ai_requests_per_minute=1)
    body = {"question": "q", "sources": SOURCES}
    async with client:
        first = await client.post(ANSWER, json=body, headers=TOKEN_A)
        second = await client.post(ANSWER, json=body, headers=TOKEN_A)
        other = await client.post(ANSWER, json=body, headers=TOKEN_B)

    assert (first.status_code, second.status_code, other.status_code) == (200, 429, 200)


# --- the Brave adapter


def brave(handler: Any) -> BraveProvider:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return BraveProvider(SecretStr("test-key"), 5, client)


async def test_brave_sends_the_key_in_a_header_and_cleans_the_results() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["token"] = request.headers["X-Subscription-Token"]
        seen["params"] = dict(request.url.params)
        seen["has_key_in_url"] = "test-key" in str(request.url)
        payload = {
            "web": {
                "results": [
                    {
                        "title": "<b>Good</b> &amp; fine",
                        "url": "https://www.site.example/page",
                        "description": "Some <strong>bold</strong>   text",
                    },
                    {"title": "Bad scheme", "url": "javascript:alert(1)", "description": "x"},
                    {"title": "No address", "description": "x"},
                    {"title": "", "url": "https://empty.example", "description": "x"},
                    "not a dict",
                    {"title": "Second", "url": "http://two.example/", "description": ""},
                ]
            }
        }
        return httpx.Response(200, content=json.dumps(payload))

    hits = await brave(handler).search("tea", count=5)

    assert seen["token"] == "test-key"
    assert seen["params"]["q"] == "tea"
    assert seen["params"]["count"] == "5"
    assert seen["has_key_in_url"] is False
    assert [(h.title, h.url, h.snippet, h.site) for h in hits] == [
        ("Good & fine", "https://www.site.example/page", "Some bold text", "site.example"),
        ("Second", "http://two.example/", "", "two.example"),
    ]


async def test_brave_respects_the_result_count() -> None:
    items = [{"title": f"T{i}", "url": f"https://e.example/{i}"} for i in range(8)]

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"web": {"results": items}})

    assert len(await brave(handler).search("x", count=3)) == 3


async def test_brave_no_web_results_is_an_empty_list() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"query": {}})

    assert await brave(handler).search("x", count=3) == []


async def test_brave_errors_carry_the_status_but_never_the_query_or_key() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "bad token test-key my secret query"})

    with pytest.raises(SearchProviderError) as caught:
        await brave(handler).search("my secret query", count=3)

    assert caught.value.status == 401
    assert "test-key" not in str(caught.value)
    assert "secret query" not in str(caught.value)


async def test_brave_network_failure_is_a_provider_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("slow")

    with pytest.raises(SearchProviderError) as caught:
        await brave(handler).search("x", count=3)

    assert caught.value.status is None
