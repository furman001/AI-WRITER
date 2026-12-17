"""Use cases: search the web and draft an answer from selected results. Nothing is stored."""

import re
import time

from app.core.errors import (
    RateLimitedError,
    ServiceUnavailableError,
    UpstreamError,
)
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.ai import AiProvider, AiProviderError
from app.infrastructure.rate_limit import RateLimiter
from app.infrastructure.search import SearchProvider, SearchProviderError
from app.modules.research import prompts
from app.modules.research.schemas import (
    AnswerRequest,
    AnswerResult,
    SearchOutput,
    SearchRequest,
    SearchResultOut,
)

logger = get_logger(__name__)

_CITATION = re.compile(r"\[(\d{1,3})\]")


class SearchKeyRejectedError(UpstreamError):
    code = "SEARCH_KEY_REJECTED"
    default_message = "The search provider rejected the request. Check BRAVE_API_KEY."


class SearchQuotaError(UpstreamError):
    code = "SEARCH_QUOTA_EXCEEDED"
    default_message = "The search provider's usage limit was reached. Try again later."


class AnswerProviderError(UpstreamError):
    code = "AI_UNAVAILABLE"
    default_message = "The AI service could not answer. Check the AI settings or try again."


async def search(
    provider: SearchProvider | None,
    limiter: RateLimiter,
    principal: Principal,
    request: SearchRequest,
    *,
    max_results: int,
) -> SearchOutput:
    if provider is None:
        raise ServiceUnavailableError("Web search is not configured on the server.")
    if not limiter.allow(principal.user_id):
        raise RateLimitedError()
    started = time.monotonic()
    try:
        hits = await provider.search(request.query, count=max_results)
    except SearchProviderError as exc:
        # Log what happened, never the query text or the key.
        logger.warning("search_request_failed", provider=provider.name, reason=str(exc))
        if exc.status in {401, 403, 422}:
            raise SearchKeyRejectedError() from exc
        if exc.status == 429:
            raise SearchQuotaError() from exc
        raise UpstreamError("The search service could not answer. Try again in a moment.") from exc
    logger.info(
        "search_request_done",
        provider=provider.name,
        results=len(hits),
        seconds=round(time.monotonic() - started, 2),
    )
    return SearchOutput(
        query=request.query,
        results=[
            SearchResultOut(title=h.title, url=h.url, snippet=h.snippet, site=h.site) for h in hits
        ],
    )


def _keep_valid_citations(text: str, source_count: int) -> tuple[str, list[int]]:
    """Remove citation numbers that do not match a selected source; list the ones that do."""
    used: list[int] = []

    def replace(match: re.Match[str]) -> str:
        number = int(match.group(1))
        if not 1 <= number <= source_count:
            return ""
        if number not in used:
            used.append(number)
        return match.group(0)

    cleaned = _CITATION.sub(replace, text)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()
    return cleaned, used


async def answer(
    provider: AiProvider | None,
    limiter: RateLimiter,
    principal: Principal,
    request: AnswerRequest,
) -> AnswerResult:
    if provider is None:
        raise ServiceUnavailableError("AI is not configured on the server.")
    if not limiter.allow(principal.user_id):
        raise RateLimitedError()
    started = time.monotonic()
    try:
        text = await provider.generate(
            system=prompts.SYSTEM, prompt=prompts.user_prompt(request.question, request.sources)
        )
    except AiProviderError as exc:
        logger.warning("research_answer_failed", provider=provider.name, reason=str(exc))
        if exc.status == 429:
            raise UpstreamError(
                "The AI provider's usage limit was reached. Wait a while and try again."
            ) from exc
        raise AnswerProviderError() from exc
    cleaned, used = _keep_valid_citations(text, len(request.sources))
    logger.info(
        "research_answer_done",
        provider=provider.name,
        sources=len(request.sources),
        output_chars=len(cleaned),
        seconds=round(time.monotonic() - started, 2),
    )
    return AnswerResult(answer=cleaned, used=used)
