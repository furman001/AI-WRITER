"""Data access for the signed-in user. Every query is scoped by the principal's user id."""

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.principal import Principal
from app.modules.identity.models import Profile, UserSettings


async def ensure_profile(session: AsyncSession, principal: Principal) -> None:
    """Create the profile and default settings on first sign-in; refresh e-mail and last seen."""
    stmt = insert(Profile).values(id=principal.user_id, email=principal.email)
    await session.execute(
        stmt.on_conflict_do_update(
            index_elements=[Profile.id],
            set_={"email": stmt.excluded.email, "last_seen_at": func.now()},
        )
    )
    await session.execute(
        insert(UserSettings).values(user_id=principal.user_id).on_conflict_do_nothing()
    )


async def get_profile(session: AsyncSession, principal: Principal) -> Profile | None:
    result = await session.execute(select(Profile).where(Profile.id == principal.user_id))
    return result.scalar_one_or_none()


async def get_settings(session: AsyncSession, principal: Principal) -> UserSettings | None:
    result = await session.execute(
        select(UserSettings).where(UserSettings.user_id == principal.user_id)
    )
    return result.scalar_one_or_none()


async def update_settings(
    session: AsyncSession, principal: Principal, changes: dict[str, str]
) -> None:
    if not changes:
        return
    await session.execute(
        update(UserSettings).where(UserSettings.user_id == principal.user_id).values(**changes)
    )
