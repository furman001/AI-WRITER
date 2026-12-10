"""Shared API response contracts.

Every JSON response uses one of two shapes:

    success: {"data": ..., "meta": {"request_id": "..."}}
    error:   {"error": {"code": "...", "message": "...", "request_id": "...", "details": [...]}}
"""

from typing import Any

from pydantic import BaseModel

from app.core.request_context import get_request_id


class Meta(BaseModel):
    request_id: str | None = None


class Envelope[T](BaseModel):
    """Success envelope."""

    data: T
    meta: Meta


class ErrorBody(BaseModel):
    code: str
    message: str
    request_id: str | None = None
    details: list[dict[str, Any]] | None = None


class ErrorEnvelope(BaseModel):
    """Error envelope."""

    error: ErrorBody


def ok[T](data: T) -> Envelope[T]:
    """Wrap ``data`` in a success envelope carrying the current request ID."""
    return Envelope[T](data=data, meta=Meta(request_id=get_request_id()))
