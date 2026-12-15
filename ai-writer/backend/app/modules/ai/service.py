"""Use case: ask the AI provider for a suggestion. Nothing is stored or applied here."""

import time

from app.core.errors import (
    AppError,
    RateLimitedError,
    ServiceUnavailableError,
    UpstreamError,
)
from app.core.logging import get_logger
from app.core.principal import Principal
from app.infrastructure.ai import AiProvider, AiProviderError
from app.infrastructure.rate_limit import RateLimiter
from app.modules.ai.prompts import system_prompt, user_prompt
from app.modules.ai.schemas import TransformRequest, TransformResult

logger = get_logger(__name__)


class AiKeyRejectedError(UpstreamError):
    code = "AI_KEY_REJECTED"
    default_message = "The AI provider rejected the request. Check GEMINI_API_KEY and GEMINI_MODEL."


class AiModelNotFoundError(UpstreamError):
    code = "AI_MODEL_NOT_FOUND"
    default_message = "The AI model was not found. Check GEMINI_MODEL in backend/.env."


class AiQuotaError(UpstreamError):
    code = "AI_QUOTA_EXCEEDED"
    default_message = "The AI provider's usage limit was reached. Wait a while and try again."


def _upstream_error(exc: AiProviderError) -> UpstreamError:
    """Turn the provider's HTTP status into a message the owner can act on."""
    if exc.status in {400, 401, 403}:
        return AiKeyRejectedError()
    if exc.status == 404:
        return AiModelNotFoundError()
    if exc.status == 429:
        return AiQuotaError()
    return UpstreamError("The AI service could not answer. Try again in a moment.")


class TooMuchTextError(AppError):
    status_code = 422
    code = "VALIDATION_ERROR"
    default_message = "The text is too long for one AI request."


async def transform(
    provider: AiProvider | None,
    limiter: RateLimiter,
    principal: Principal,
    request: TransformRequest,
    *,
    max_chars: int,
) -> TransformResult:
    if provider is None:
        raise ServiceUnavailableError("AI is not configured on the server.")
    if len(request.text) > max_chars:
        raise TooMuchTextError(f"Select less text: the limit is {max_chars} characters.")
    if not limiter.allow(principal.user_id):
        raise RateLimitedError()

    started = time.monotonic()
    try:
        suggestion = await provider.generate(
            system=system_prompt(request.action), prompt=user_prompt(request.text)
        )
    except AiProviderError as exc:
        # Log what happened, never the document text or the prompt.
        logger.warning(
            "ai_request_failed",
            provider=provider.name,
            action=request.action,
            reason=str(exc),  # e.g. "Gemini answered with HTTP 404." (never text or keys)
        )
        raise _upstream_error(exc) from exc

    logger.info(
        "ai_request_done",
        provider=provider.name,
        action=request.action,
        input_chars=len(request.text),
        output_chars=len(suggestion),
        seconds=round(time.monotonic() - started, 2),
    )
    return TransformResult(action=request.action, suggestion=suggestion)
