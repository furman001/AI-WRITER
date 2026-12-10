from fastapi import APIRouter

from app.api.deps import SettingsDep
from app.core.schemas import Envelope, ok
from app.modules.workspace.schemas import WorkspaceOverview
from app.modules.workspace.service import build_overview

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.get("/overview", summary="Application overview for the dashboard")
async def get_overview(settings: SettingsDep) -> Envelope[WorkspaceOverview]:
    """Public, non-user-specific application information. Per-user data arrives in Phase 3+."""
    return ok(build_overview(settings))
