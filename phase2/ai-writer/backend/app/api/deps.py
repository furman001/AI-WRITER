"""FastAPI dependencies that expose application-scoped objects to routers."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AuthenticationError, ForbiddenError, ServiceUnavailableError
from app.core.principal import Principal
from app.infrastructure.auth import TokenVerifier
from app.infrastructure.db import Database

# auto_error=False: a missing header must produce our 401 envelope, not FastAPI's default.
_bearer_scheme = HTTPBearer(auto_error=False)


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_database(request: Request) -> Database:
    database: Database = request.app.state.database
    return database


async def get_session(
    database: Annotated[Database, Depends(get_database)],
) -> AsyncIterator[AsyncSession]:
    async for session in database.session():
        yield session


SettingsDep = Annotated[Settings, Depends(get_app_settings)]
DatabaseDep = Annotated[Database, Depends(get_database)]
SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_principal(
    request: Request,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
) -> Principal:
    """Authenticate the request and apply the e-mail allow-list.

    The user identity comes only from the verified token, never from the request body, query
    string or path. A missing or invalid token is 401; a valid user who is not on the allow-list
    is 403.
    """
    verifier: TokenVerifier | None = request.app.state.token_verifier
    if verifier is None:
        raise ServiceUnavailableError("Authentication is not configured on the server.")
    if credentials is None:
        raise AuthenticationError("Sign in to continue.")

    claims = await verifier.verify(credentials.credentials)
    if claims.email not in settings.allowed_emails:
        raise ForbiddenError()
    return Principal(user_id=claims.user_id, email=claims.email)


PrincipalDep = Annotated[Principal, Depends(get_principal)]
