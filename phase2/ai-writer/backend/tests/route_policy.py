"""Authorization classification of every HTTP route.

Rule (see docs/security.md): each route must be declared here. A route is either

- ``public``: no user data, callable without authentication, or
- ``user_scoped``: reads or writes user-owned data. Starting in Phase 2, every ``user_scoped``
  route must also appear in ``tests/test_cross_user_isolation.py`` so that user B can never reach
  user A's resource through it.

Adding a route without classifying it makes ``test_route_policy.py`` fail.
"""

from typing import Literal

Policy = Literal["public", "user_scoped"]

ROUTE_POLICY: dict[tuple[str, str], Policy] = {
    ("GET", "/api/v1/health"): "public",
    ("GET", "/api/v1/ready"): "public",
    ("GET", "/api/v1/workspace/overview"): "public",
    ("GET", "/api/v1/me"): "user_scoped",
    ("PATCH", "/api/v1/me/settings"): "user_scoped",
}
