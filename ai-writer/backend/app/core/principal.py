"""The authenticated caller, created once per request from a verified token."""

import uuid
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Principal:
    """Identity of the signed-in user.

    Services and repositories receive a ``Principal`` (never a raw user id from a request), and
    every query on user-owned data is scoped by ``principal.user_id``. See docs/security.md.
    """

    user_id: uuid.UUID
    email: str
