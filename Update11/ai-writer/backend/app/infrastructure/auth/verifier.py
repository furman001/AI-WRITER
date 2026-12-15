"""Verification of Supabase Auth access tokens (JWTs) against the project's public signing keys.

Supabase publishes the public keys at ``<SUPABASE_URL>/auth/v1/.well-known/jwks.json``. The
backend only needs the public keys: no Supabase secret is stored here. Only asymmetric
algorithms are accepted, so a token signed with a shared secret (or ``alg: none``) is rejected.
"""

import asyncio
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

import jwt
from jwt import PyJWKClient, PyJWKClientConnectionError

from app.core.config import Settings
from app.core.errors import AuthenticationError, ServiceUnavailableError
from app.core.logging import get_logger

logger = get_logger(__name__)

ALLOWED_ALGORITHMS = ["ES256", "RS256"]
JWKS_CACHE_SECONDS = 600
JWKS_TIMEOUT_SECONDS = 5

# Given a token, return the public key that should verify it (may block on the network).
SigningKeyProvider = Callable[[str], Any]


@dataclass(frozen=True, slots=True)
class TokenClaims:
    user_id: uuid.UUID
    email: str


class TokenVerifier(Protocol):
    async def verify(self, token: str) -> TokenClaims: ...


class SupabaseTokenVerifier:
    def __init__(
        self,
        *,
        issuer: str,
        audience: str,
        signing_key_provider: SigningKeyProvider,
        leeway_seconds: int = 0,
    ) -> None:
        self._leeway = leeway_seconds
        self._issuer = issuer
        self._audience = audience
        self._signing_key_provider = signing_key_provider

    async def verify(self, token: str) -> TokenClaims:
        try:
            # The JWKS lookup uses blocking I/O: keep it off the event loop.
            key = await asyncio.to_thread(self._signing_key_provider, token)
            claims: dict[str, Any] = jwt.decode(
                token,
                key,
                algorithms=ALLOWED_ALGORITHMS,
                audience=self._audience,
                issuer=self._issuer,
                leeway=self._leeway,
                options={"require": ["exp", "sub", "aud", "iss"]},
            )
        except PyJWKClientConnectionError as exc:
            logger.warning("token_keys_unreachable", detail=str(exc))
            raise ServiceUnavailableError("Authentication service is unreachable.") from exc
        except jwt.PyJWTError as exc:
            # Only the library's reason is logged (for example "Signature has expired"); the
            # token itself is never written to the logs.
            logger.warning("token_rejected", reason=type(exc).__name__, detail=str(exc))
            raise AuthenticationError("The access token is invalid or expired.") from exc

        if claims.get("is_anonymous") is True or claims.get("role") != "authenticated":
            raise AuthenticationError("The access token is not for a signed-in user.")
        email = claims.get("email")
        if not isinstance(email, str) or not email:
            raise AuthenticationError("The access token has no e-mail address.")
        try:
            user_id = uuid.UUID(str(claims["sub"]))
        except ValueError as exc:
            raise AuthenticationError("The access token is invalid.") from exc
        return TokenClaims(user_id=user_id, email=email.strip().lower())


def build_token_verifier(settings: Settings) -> TokenVerifier | None:
    """Create the production verifier, or ``None`` when Supabase is not configured."""
    issuer = settings.auth_issuer
    if issuer is None:
        return None
    jwks_client = PyJWKClient(
        f"{issuer}/.well-known/jwks.json",
        cache_keys=True,
        lifespan=JWKS_CACHE_SECONDS,
        timeout=JWKS_TIMEOUT_SECONDS,
    )

    def provider(token: str) -> Any:
        return jwks_client.get_signing_key_from_jwt(token).key

    return SupabaseTokenVerifier(
        issuer=issuer,
        audience=settings.supabase_jwt_audience,
        signing_key_provider=provider,
        leeway_seconds=settings.auth_clock_skew_seconds,
    )
