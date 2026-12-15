"""Use cases for the signed-in user's profile and preferences."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.principal import Principal
from app.modules.identity import repository
from app.modules.identity.schemas import MeOut, SettingsOut, SettingsUpdate


async def _load_me(session: AsyncSession, principal: Principal) -> MeOut:
    profile = await repository.get_profile(session, principal)
    settings = await repository.get_settings(session, principal)
    if profile is None or settings is None:
        raise NotFoundError("Profile not found.")
    return MeOut(
        id=profile.id,
        email=profile.email,
        display_name=profile.display_name,
        created_at=profile.created_at,
        settings=SettingsOut(
            ui_language=settings.ui_language,
            theme=settings.theme,
            # Both timestamps are equal until the first UPDATE.
            is_customized=settings.updated_at > settings.created_at,
        ),
    )


async def get_me(session: AsyncSession, principal: Principal) -> MeOut:
    """Return the caller's profile, creating it on first sign-in."""
    await repository.ensure_profile(session, principal)
    await session.commit()
    return await _load_me(session, principal)


async def update_my_settings(
    session: AsyncSession, principal: Principal, update: SettingsUpdate
) -> MeOut:
    await repository.ensure_profile(session, principal)
    await repository.update_settings(
        session, principal, update.model_dump(exclude_none=True, exclude_unset=True)
    )
    await session.commit()
    return await _load_me(session, principal)
