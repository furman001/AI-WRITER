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
    ("GET", "/api/v1/documents"): "user_scoped",
    ("POST", "/api/v1/documents"): "user_scoped",
    ("GET", "/api/v1/documents/{document_id}"): "user_scoped",
    ("PATCH", "/api/v1/documents/{document_id}"): "user_scoped",
    ("DELETE", "/api/v1/documents/{document_id}"): "user_scoped",
    ("POST", "/api/v1/documents/{document_id}/restore"): "user_scoped",
    ("POST", "/api/v1/documents/{document_id}/duplicate"): "user_scoped",
    ("PUT", "/api/v1/documents/{document_id}/folder"): "user_scoped",
    ("POST", "/api/v1/ai/transform"): "user_scoped",
    ("POST", "/api/v1/research/search"): "user_scoped",
    ("POST", "/api/v1/research/answer"): "user_scoped",
    ("GET", "/api/v1/folders"): "user_scoped",
    ("POST", "/api/v1/folders"): "user_scoped",
    ("PATCH", "/api/v1/folders/{folder_id}"): "user_scoped",
    ("DELETE", "/api/v1/folders/{folder_id}"): "user_scoped",
    ("DELETE", "/api/v1/documents/{document_id}/permanent"): "user_scoped",
    ("POST", "/api/v1/files"): "user_scoped",
    ("GET", "/api/v1/files"): "user_scoped",
    ("GET", "/api/v1/files/{file_id}"): "user_scoped",
    ("GET", "/api/v1/files/{file_id}/download"): "user_scoped",
    ("DELETE", "/api/v1/files/{file_id}"): "user_scoped",
    ("POST", "/api/v1/files/{file_id}/ocr"): "user_scoped",
    ("POST", "/api/v1/images"): "user_scoped",
    ("GET", "/api/v1/images/{image_id}"): "user_scoped",
    ("GET", "/api/v1/documents/{document_id}/versions"): "user_scoped",
    ("POST", "/api/v1/documents/{document_id}/versions"): "user_scoped",
    ("GET", "/api/v1/documents/{document_id}/versions/{version_id}"): "user_scoped",
    ("POST", "/api/v1/documents/{document_id}/versions/{version_id}/restore"): "user_scoped",
}
