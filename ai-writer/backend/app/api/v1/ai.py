from fastapi import APIRouter, Request

from app.api.deps import PrincipalDep, SettingsDep
from app.core.schemas import Envelope, ok
from app.infrastructure.ai import AiProvider
from app.infrastructure.rate_limit import RateLimiter
from app.modules.ai import service
from app.modules.ai.schemas import TransformRequest, TransformResult

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/transform", summary="Ask the AI for a suggestion (nothing is saved or applied)")
async def transform(
    body: TransformRequest, request: Request, principal: PrincipalDep, settings: SettingsDep
) -> Envelope[TransformResult]:
    provider: AiProvider | None = request.app.state.ai_provider
    limiter: RateLimiter = request.app.state.ai_rate_limiter
    return ok(
        await service.transform(
            provider, limiter, principal, body, max_chars=settings.ai_max_input_chars
        )
    )
