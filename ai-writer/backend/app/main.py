"""Application factory.

Run with:  uvicorn app.main:create_app --factory --reload
"""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.v1.router import api_v1_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging, get_logger
from app.core.request_context import REQUEST_ID_HEADER, RequestContextMiddleware
from app.core.security import SecurityHeadersMiddleware
from app.infrastructure.ai import AiProvider, GeminiProvider, build_ai_provider
from app.infrastructure.auth import TokenVerifier, build_token_verifier
from app.infrastructure.db import Database
from app.infrastructure.rate_limit import RateLimiter
from app.infrastructure.search import BraveProvider, SearchProvider, build_search_provider
from app.infrastructure.storage import StorageAdapter, build_storage
from app.worker import run_forever

API_V1_PREFIX = "/api/v1"


def create_app(
    settings: Settings | None = None,
    *,
    token_verifier: TokenVerifier | None = None,
    ai_provider: AiProvider | None = None,
    search_provider: SearchProvider | None = None,
    storage: StorageAdapter | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.use_json_logs)
    logger = get_logger(__name__)
    database = Database(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        logger.info(
            "application_starting",
            app=settings.app_name,
            version=__version__,
            environment=settings.environment,
        )
        stop_worker = asyncio.Event()
        worker_task: asyncio.Task[None] | None = None
        if settings.job_worker_enabled:
            worker_task = asyncio.create_task(
                run_forever(
                    database,
                    app.state.storage,
                    settings,
                    stop_worker,
                    app.state.ai_provider,
                )
            )
        yield
        stop_worker.set()
        if worker_task is not None:
            await worker_task
        await database.dispose()
        if isinstance(app.state.ai_provider, GeminiProvider):
            await app.state.ai_provider.aclose()
        if isinstance(app.state.search_provider, BraveProvider):
            await app.state.search_provider.aclose()
        logger.info("application_stopped")

    docs_enabled = not settings.is_production
    app = FastAPI(
        title=f"{settings.app_name} API",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs" if docs_enabled else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if docs_enabled else None,
    )
    app.state.settings = settings
    app.state.database = database
    # Tests inject a verifier with local keys; production builds one from SUPABASE_URL.
    app.state.token_verifier = token_verifier or build_token_verifier(settings)
    # Tests inject a fake provider; otherwise it is built from AI_PROVIDER / GEMINI_API_KEY.
    app.state.ai_provider = ai_provider or build_ai_provider(settings)
    app.state.search_provider = search_provider or build_search_provider(settings)
    app.state.storage = storage or build_storage(settings)
    app.state.ai_rate_limiter = RateLimiter(settings.ai_requests_per_minute)
    app.state.search_rate_limiter = RateLimiter(settings.search_requests_per_minute)

    register_exception_handlers(app)

    # add_middleware wraps outward: the last one added runs first.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,  # tokens are sent in the Authorization header, not cookies
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Idempotency-Key",
            "X-Filename",
            REQUEST_ID_HEADER,
        ],
        expose_headers=[REQUEST_ID_HEADER],
        max_age=600,
    )
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(SecurityHeadersMiddleware, enable_hsts=settings.is_production)

    app.include_router(api_v1_router, prefix=API_V1_PREFIX)
    return app
