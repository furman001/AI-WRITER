from fastapi import APIRouter

from app.api.deps import DatabaseDep
from app.core.errors import ServiceUnavailableError
from app.core.schemas import Envelope, ErrorEnvelope, ok
from app.modules.health.schemas import LivenessStatus, ReadinessStatus
from app.modules.health.service import check_readiness

router = APIRouter(tags=["health"])


@router.get("/health", summary="Liveness probe")
async def health() -> Envelope[LivenessStatus]:
    """The process is running. Does not touch any dependency."""
    return ok(LivenessStatus(status="ok"))


@router.get(
    "/ready",
    summary="Readiness probe",
    responses={503: {"model": ErrorEnvelope, "description": "A dependency is unavailable"}},
)
async def ready(database: DatabaseDep) -> Envelope[ReadinessStatus]:
    """The service can handle traffic: every required dependency is reachable."""
    report = await check_readiness(database)
    if not report.ready:
        raise ServiceUnavailableError(
            details=[
                {"check": name, "status": "ok" if healthy else "unavailable"}
                for name, healthy in report.checks.items()
            ]
        )
    return ok(ReadinessStatus(status="ready", checks=dict.fromkeys(report.checks, "ok")))
