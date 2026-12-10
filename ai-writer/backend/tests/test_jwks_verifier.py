"""The production verifier fetches the public keys over HTTP (JWKS), like Supabase's endpoint."""

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicKey
from jwt.algorithms import ECAlgorithm

from app.core.errors import AuthenticationError, ServiceUnavailableError
from app.infrastructure.auth import build_token_verifier
from tests.auth_helpers import OTHER_KEY, SIGNING_KEY, USER_A_ID, make_token
from tests.conftest import make_settings


def _jwks(public_key: EllipticCurvePublicKey, kid: str = "test-key") -> bytes:
    jwk = json.loads(ECAlgorithm.to_jwk(public_key))
    jwk.update({"kid": kid, "alg": "ES256", "use": "sig"})
    return json.dumps({"keys": [jwk]}).encode()


@pytest.fixture
def jwks_server() -> Iterator[str]:
    body = _jwks(SIGNING_KEY.public_key())

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path != "/auth/v1/.well-known/jwks.json":
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: object) -> None:  # keep test output quiet
            return

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    thread.join()


async def test_verifies_a_token_using_keys_fetched_from_the_jwks_endpoint(jwks_server: str) -> None:
    settings = make_settings(supabase_url=jwks_server)
    verifier = build_token_verifier(settings)
    assert verifier is not None
    token = make_token(issuer=f"{jwks_server}/auth/v1")

    claims = await verifier.verify(token)

    assert claims.user_id == USER_A_ID


async def test_rejects_a_token_signed_by_a_key_the_endpoint_does_not_publish(
    jwks_server: str,
) -> None:
    verifier = build_token_verifier(make_settings(supabase_url=jwks_server))
    assert verifier is not None
    token = make_token(key=OTHER_KEY, issuer=f"{jwks_server}/auth/v1")

    with pytest.raises(AuthenticationError):
        await verifier.verify(token)


async def test_unknown_key_id_is_rejected(jwks_server: str) -> None:
    verifier = build_token_verifier(make_settings(supabase_url=jwks_server))
    assert verifier is not None
    token = jwt.encode(
        {"sub": str(USER_A_ID)}, SIGNING_KEY, algorithm="ES256", headers={"kid": "unknown"}
    )

    with pytest.raises(AuthenticationError):
        await verifier.verify(token)


async def test_unreachable_key_endpoint_is_a_503_not_a_401() -> None:
    # Port 1 never listens: the key set cannot be fetched.
    verifier = build_token_verifier(make_settings(supabase_url="http://127.0.0.1:1"))
    assert verifier is not None

    with pytest.raises(ServiceUnavailableError):
        await verifier.verify(make_token(issuer="http://127.0.0.1:1/auth/v1"))


def test_no_verifier_without_a_supabase_url() -> None:
    assert build_token_verifier(make_settings()) is None
