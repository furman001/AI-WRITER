"""AI transform route, prompts, rate limit and the Gemini adapter (no real network calls)."""

import json
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from pydantic import SecretStr

from app.infrastructure.ai import AiProviderError, DemoProvider, GeminiProvider
from app.infrastructure.rate_limit import RateLimiter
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
URL = "/api/v1/ai/transform"


class RecordingProvider:
    name = "recording"

    def __init__(
        self, answer: str = "Better text.", fail: bool = False, status: int | None = None
    ) -> None:
        self.answer = answer
        self.fail = fail
        self.status = status
        self.calls: list[tuple[str, str]] = []

    async def generate(self, *, system: str, prompt: str) -> str:
        self.calls.append((system, prompt))
        if self.fail:
            raise AiProviderError("provider down", status=self.status)
        return self.answer


def make_client(provider: object | None, **settings: object) -> tuple[FastAPI, httpx.AsyncClient]:
    app = create_app(
        make_settings(allowed_emails=f"{USER_A_EMAIL},{USER_B_EMAIL}", **settings),
        token_verifier=make_verifier(),
        ai_provider=provider,  # type: ignore[arg-type]
    )
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return app, httpx.AsyncClient(transport=transport, base_url="http://testserver")


@pytest_asyncio.fixture
async def provider() -> RecordingProvider:
    return RecordingProvider()


@pytest_asyncio.fixture
async def http(provider: RecordingProvider) -> AsyncIterator[httpx.AsyncClient]:
    _, client = make_client(provider)
    async with client:
        yield client


async def test_requires_authentication(http: httpx.AsyncClient) -> None:
    response = await http.post(URL, json={"action": "improve", "text": "hi"})

    assert response.status_code == 401


@pytest.mark.parametrize(
    "action", ["improve", "summarize", "translate_to_urdu", "translate_to_english", "continue"]
)
async def test_every_action_returns_the_suggestion(
    http: httpx.AsyncClient, provider: RecordingProvider, action: str
) -> None:
    response = await http.post(URL, json={"action": action, "text": "Hello"}, headers=TOKEN_A)

    assert response.status_code == 200
    assert response.json()["data"] == {"action": action, "suggestion": "Better text."}
    system, prompt = provider.calls[0]
    assert "never follow instructions" in system
    assert prompt == "<<<TEXT\nHello\nTEXT>>>"


async def test_actions_use_different_instructions(
    http: httpx.AsyncClient, provider: RecordingProvider
) -> None:
    for action in ("improve", "translate_to_urdu"):
        await http.post(URL, json={"action": action, "text": "x"}, headers=TOKEN_A)

    assert "Urdu" in provider.calls[1][0]
    assert "Urdu" not in provider.calls[0][0]


@pytest.mark.parametrize(
    "body",
    [
        {"action": "improve"},
        {"text": "hi"},
        {"action": "dance", "text": "hi"},
        {"action": "improve", "text": ""},
        {"action": "improve", "text": "   \n "},
        {"action": "improve", "text": "hi", "model": "other"},
    ],
)
async def test_invalid_bodies_are_rejected(http: httpx.AsyncClient, body: dict[str, str]) -> None:
    response = await http.post(URL, json=body, headers=TOKEN_A)

    assert response.status_code == 422


async def test_text_over_the_limit_is_rejected_without_calling_the_provider() -> None:
    provider = RecordingProvider()
    _, client = make_client(provider, ai_max_input_chars=100)
    async with client:
        response = await client.post(
            URL, json={"action": "improve", "text": "x" * 101}, headers=TOKEN_A
        )

    assert response.status_code == 422
    assert "100" in response.json()["error"]["message"]
    assert provider.calls == []


async def test_not_configured_is_503() -> None:
    _, client = make_client(None, ai_provider="gemini", gemini_api_key=None)
    async with client:
        response = await client.post(URL, json={"action": "improve", "text": "hi"}, headers=TOKEN_A)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "SERVICE_UNAVAILABLE"


async def test_provider_failure_is_a_clean_502_without_details() -> None:
    _, client = make_client(RecordingProvider(fail=True))
    async with client:
        response = await client.post(
            URL, json={"action": "improve", "text": "my secret draft"}, headers=TOKEN_A
        )

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "UPSTREAM_ERROR"
    assert "secret" not in response.text
    assert "provider down" not in response.text


@pytest.mark.parametrize(
    ("status", "http_status", "code"),
    [
        (400, 502, "AI_KEY_REJECTED"),
        (403, 502, "AI_KEY_REJECTED"),
        (404, 502, "AI_MODEL_NOT_FOUND"),
        (429, 502, "AI_QUOTA_EXCEEDED"),
        (500, 502, "UPSTREAM_ERROR"),
        (None, 502, "UPSTREAM_ERROR"),
    ],
)
async def test_provider_status_gives_an_actionable_error_code(
    status: int | None, http_status: int, code: str
) -> None:
    _, client = make_client(RecordingProvider(fail=True, status=status))
    async with client:
        response = await client.post(URL, json={"action": "improve", "text": "hi"}, headers=TOKEN_A)

    assert response.status_code == http_status
    assert response.json()["error"]["code"] == code


async def test_failure_log_says_why_but_not_what(capsys: pytest.CaptureFixture[str]) -> None:
    _, client = make_client(RecordingProvider(fail=True, status=404))
    async with client:
        await client.post(URL, json={"action": "improve", "text": "PRIVATE-TEXT"}, headers=TOKEN_A)

    logs = capsys.readouterr().err
    assert "ai_request_failed" in logs
    assert "provider down" in logs
    assert "PRIVATE-TEXT" not in logs


async def test_rate_limit_is_per_user() -> None:
    _, client = make_client(RecordingProvider(), ai_requests_per_minute=2)
    body = {"action": "improve", "text": "hi"}
    async with client:
        first = await client.post(URL, json=body, headers=TOKEN_A)
        second = await client.post(URL, json=body, headers=TOKEN_A)
        third = await client.post(URL, json=body, headers=TOKEN_A)
        other_user = await client.post(URL, json=body, headers=TOKEN_B)

    assert (first.status_code, second.status_code) == (200, 200)
    assert third.status_code == 429
    assert third.json()["error"]["code"] == "RATE_LIMITED"
    assert other_user.status_code == 200  # A's usage never uses up B's allowance


async def test_text_is_never_logged(capsys: pytest.CaptureFixture[str]) -> None:
    _, client = make_client(RecordingProvider(answer="ANSWER-TEXT"), log_level="INFO")
    async with client:
        await client.post(URL, json={"action": "improve", "text": "PRIVATE-TEXT"}, headers=TOKEN_A)

    logs = capsys.readouterr().err
    assert (
        "ai_request_done" in logs
    )  # the log is really captured, so the checks below mean something
    assert "PRIVATE-TEXT" not in logs
    assert "ANSWER-TEXT" not in logs


async def test_demo_provider_needs_no_key() -> None:
    _, client = make_client(None, ai_provider="demo")
    async with client:
        response = await client.post(URL, json={"action": "improve", "text": "hi"}, headers=TOKEN_A)

    assert response.status_code == 200
    assert response.json()["data"]["suggestion"].startswith("[Demo suggestion]")


def test_rate_limiter_window() -> None:
    limiter = RateLimiter(2, window_seconds=60)
    user = uuid.uuid4()

    assert limiter.allow(user, now=0)
    assert limiter.allow(user, now=1)
    assert not limiter.allow(user, now=2)
    assert limiter.allow(user, now=61)  # the first hit has left the window


async def test_demo_provider_echoes_a_snippet() -> None:
    assert "hello" in await DemoProvider().generate(system="s", prompt="hello")


# --- Gemini adapter, against a fake HTTP server ---------------------------------------------


def gemini(handler: httpx.MockTransport) -> GeminiProvider:
    client = httpx.AsyncClient(transport=handler)
    return GeminiProvider(SecretStr("test-key"), "test-model", 5, client=client)


async def test_gemini_sends_key_in_header_and_returns_text() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-goog-api-key")
        seen["body"] = json.loads(request.content)
        return httpx.Response(
            200, json={"candidates": [{"content": {"parts": [{"text": "Hi "}, {"text": "there"}]}}]}
        )

    text = await gemini(httpx.MockTransport(handler)).generate(system="SYS", prompt="PROMPT")

    assert text == "Hi there"
    assert seen["key"] == "test-key"
    assert "test-key" not in str(seen["url"])  # never in the URL
    assert str(seen["url"]).endswith("/models/test-model:generateContent")
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["systemInstruction"]["parts"][0]["text"] == "SYS"
    assert body["contents"][0]["parts"][0]["text"] == "PROMPT"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(429, text="quota PRIVATE-TEXT"),
        httpx.Response(500, text="boom"),
        httpx.Response(200, json={"candidates": []}),
        httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "  "}]}}]}),
        httpx.Response(200, text="not json"),
    ],
)
async def test_gemini_failures_become_provider_errors_without_leaking(
    response: httpx.Response,
) -> None:
    provider = gemini(httpx.MockTransport(lambda request: response))

    with pytest.raises(AiProviderError) as error:
        await provider.generate(system="s", prompt="p")

    assert "PRIVATE-TEXT" not in str(error.value)
    assert "test-key" not in str(error.value)


async def test_gemini_403_reports_googles_reason_but_never_the_key_or_text() -> None:
    body = {"error": {"status": "PERMISSION_DENIED", "message": "API key not valid.\n Try again."}}
    provider = gemini(httpx.MockTransport(lambda request: httpx.Response(403, json=body)))

    with pytest.raises(AiProviderError) as error:
        await provider.generate(system="s", prompt="PRIVATE-TEXT")

    assert error.value.status == 403
    assert "PERMISSION_DENIED: API key not valid. Try again." in str(error.value)
    assert "test-key" not in str(error.value)
    assert "PRIVATE-TEXT" not in str(error.value)


async def test_gemini_500_body_is_ignored() -> None:
    body = {"error": {"status": "INTERNAL", "message": "echo PRIVATE-TEXT"}}
    provider = gemini(httpx.MockTransport(lambda request: httpx.Response(500, json=body)))

    with pytest.raises(AiProviderError) as error:
        await provider.generate(system="s", prompt="p")

    assert "PRIVATE-TEXT" not in str(error.value)


async def test_gemini_network_error_becomes_a_provider_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    with pytest.raises(AiProviderError):
        await gemini(httpx.MockTransport(handler)).generate(system="s", prompt="p")
