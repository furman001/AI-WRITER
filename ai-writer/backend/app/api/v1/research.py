from fastapi import APIRouter, Request

from app.api.deps import PrincipalDep, SettingsDep
from app.core.schemas import Envelope, ok
from app.infrastructure.ai import AiProvider
from app.infrastructure.rate_limit import RateLimiter
from app.infrastructure.search import SearchProvider
from app.modules.research import service
from app.modules.research.schemas import (
    AnswerRequest,
    AnswerResult,
    SearchOutput,
    SearchRequest,
)

router = APIRouter(prefix="/research", tags=["research"])


@router.post("/search", summary="Search the web (nothing is saved)")
async def search(
    body: SearchRequest, request: Request, principal: PrincipalDep, settings: SettingsDep
) -> Envelope[SearchOutput]:
    provider: SearchProvider | None = request.app.state.search_provider
    limiter: RateLimiter = request.app.state.search_rate_limiter
    return ok(
        await service.search(
            provider, limiter, principal, body, max_results=settings.search_max_results
        )
    )


@router.post("/answer", summary="Draft an answer from selected results (nothing is saved)")
async def answer(
    body: AnswerRequest, request: Request, principal: PrincipalDep
) -> Envelope[AnswerResult]:
    provider: AiProvider | None = request.app.state.ai_provider
    limiter: RateLimiter = request.app.state.ai_rate_limiter
    return ok(await service.answer(provider, limiter, principal, body))
