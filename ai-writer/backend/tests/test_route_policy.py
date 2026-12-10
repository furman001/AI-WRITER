"""Fail when a route is added without an explicit authorization classification."""

from fastapi import FastAPI

from tests.route_policy import ROUTE_POLICY

HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def _declared_routes(app: FastAPI) -> set[tuple[str, str]]:
    """List API routes from the generated OpenAPI schema (stable across FastAPI versions)."""
    schema = app.openapi()
    return {
        (method.upper(), path)
        for path, operations in schema["paths"].items()
        for method in operations
        if method in HTTP_METHODS
    }


def test_declared_routes_are_discovered(app: FastAPI) -> None:
    assert ("GET", "/api/v1/health") in _declared_routes(app)


def test_every_route_has_an_authorization_policy(app: FastAPI) -> None:
    unclassified = _declared_routes(app) - set(ROUTE_POLICY)

    assert not unclassified, f"Classify these routes in tests/route_policy.py: {unclassified}"


def test_policy_has_no_stale_entries(app: FastAPI) -> None:
    stale = set(ROUTE_POLICY) - _declared_routes(app)

    assert not stale, f"Remove routes that no longer exist from tests/route_policy.py: {stale}"
