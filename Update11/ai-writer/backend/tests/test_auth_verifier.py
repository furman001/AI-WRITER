"""Token verification: only a correctly signed, unexpired token for this project is accepted."""

import time

import pytest

from app.core.errors import AuthenticationError
from tests.auth_helpers import (
    ISSUER,
    OTHER_KEY,
    USER_A_EMAIL,
    USER_A_ID,
    make_token,
    make_verifier,
    make_verifier_with_leeway,
)


async def test_accepts_a_valid_token() -> None:
    claims = await make_verifier().verify(make_token(email="Alice@Example.com"))

    assert claims.user_id == USER_A_ID
    assert claims.email == USER_A_EMAIL  # normalised to lower case


@pytest.mark.parametrize(
    "token",
    [
        pytest.param("not-a-jwt", id="garbage"),
        pytest.param(make_token(key=OTHER_KEY), id="signed-by-an-untrusted-key"),
        pytest.param(make_token(expires_in=-60), id="expired"),
        pytest.param(make_token(audience="somebody-else"), id="wrong-audience"),
        pytest.param(make_token(issuer="https://evil.example.com/auth/v1"), id="wrong-issuer"),
        pytest.param(make_token(issuer=ISSUER + "/"), id="issuer-with-trailing-slash"),
        pytest.param(make_token(extra={"is_anonymous": True}), id="anonymous-user"),
        pytest.param(make_token(extra={"role": "anon"}), id="not-authenticated-role"),
        pytest.param(make_token(email=None), id="no-email"),
        pytest.param(make_token(extra={"sub": "not-a-uuid"}), id="bad-subject"),
    ],
)
async def test_rejects_invalid_tokens(token: str) -> None:
    with pytest.raises(AuthenticationError):
        await make_verifier().verify(token)


async def test_rejects_hs256_tokens_signed_with_a_shared_secret() -> None:
    # Algorithm confusion: an HS256 token must never be accepted, whatever secret signed it.
    token = make_token(key="x" * 64, algorithm="HS256")

    with pytest.raises(AuthenticationError):
        await make_verifier().verify(token)


async def test_rejects_unsigned_tokens() -> None:
    import base64
    import json

    def part(data: dict[str, object]) -> str:
        return base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=").decode()

    token = f"{part({'alg': 'none', 'typ': 'JWT'})}.{part({'sub': str(USER_A_ID)})}."

    with pytest.raises(AuthenticationError):
        await make_verifier().verify(token)


async def test_small_clock_differences_are_tolerated_but_not_large_ones() -> None:
    future = {"iat": int(time.time()) + 20}  # this PC's clock is 20 seconds behind
    far_future = {"iat": int(time.time()) + 300}
    lenient = make_verifier_with_leeway(30)

    assert (await lenient.verify(make_token(extra=future))).user_id == USER_A_ID
    with pytest.raises(AuthenticationError):
        await lenient.verify(make_token(extra=far_future))
    with pytest.raises(AuthenticationError):
        await make_verifier_with_leeway(0).verify(make_token(extra=future))
    with pytest.raises(AuthenticationError):
        await lenient.verify(make_token(expires_in=-120))  # clearly expired stays expired
