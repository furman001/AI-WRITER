from fastapi import APIRouter

from app.api.deps import PrincipalDep, SessionDep
from app.core.schemas import Envelope, ok
from app.modules.identity import service
from app.modules.identity.schemas import MeOut, SettingsUpdate

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", summary="The signed-in user's profile and settings")
async def read_me(principal: PrincipalDep, session: SessionDep) -> Envelope[MeOut]:
    return ok(await service.get_me(session, principal))


@router.patch("/settings", summary="Update the signed-in user's settings")
async def update_settings(
    body: SettingsUpdate, principal: PrincipalDep, session: SessionDep
) -> Envelope[MeOut]:
    return ok(await service.update_my_settings(session, principal, body))
