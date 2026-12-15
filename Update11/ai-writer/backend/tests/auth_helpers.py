"""Helpers that mint Supabase-shaped access tokens signed with a throw-away local key pair."""

import time
import uuid
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

from app.infrastructure.auth import SupabaseTokenVerifier

SUPABASE_URL = "https://test-project.supabase.co"
ISSUER = f"{SUPABASE_URL}/auth/v1"
AUDIENCE = "authenticated"

SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())  # a key the verifier does NOT trust

USER_A_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
USER_B_ID = uuid.UUID("22222222-2222-4222-8222-222222222222")
USER_A_EMAIL = "alice@example.com"
USER_B_EMAIL = "bob@example.com"
OUTSIDER_ID = uuid.UUID("33333333-3333-4333-8333-333333333333")
OUTSIDER_EMAIL = "mallory@example.com"


def make_token(
    user_id: uuid.UUID = USER_A_ID,
    email: str | None = USER_A_EMAIL,
    *,
    key: Any = SIGNING_KEY,
    algorithm: str = "ES256",
    issuer: str = ISSUER,
    audience: str = AUDIENCE,
    expires_in: int = 3600,
    extra: dict[str, Any] | None = None,
) -> str:
    now = int(time.time())
    claims: dict[str, Any] = {
        "sub": str(user_id),
        "aud": audience,
        "iss": issuer,
        "iat": now,
        "exp": now + expires_in,
        "role": "authenticated",
        "is_anonymous": False,
    }
    if email is not None:
        claims["email"] = email
    claims.update(extra or {})
    return jwt.encode(claims, key, algorithm=algorithm, headers={"kid": "test-key"})


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def make_verifier_with_leeway(leeway_seconds: int) -> SupabaseTokenVerifier:
    public_key = SIGNING_KEY.public_key()
    return SupabaseTokenVerifier(
        issuer=ISSUER,
        audience=AUDIENCE,
        signing_key_provider=lambda _token: public_key,
        leeway_seconds=leeway_seconds,
    )


def make_verifier() -> SupabaseTokenVerifier:
    return make_verifier_with_leeway(0)
