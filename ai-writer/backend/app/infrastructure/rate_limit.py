"""A small in-memory sliding-window limiter (one process; enough for a personal deployment)."""

import time
import uuid
from collections import defaultdict, deque


class RateLimiter:
    def __init__(self, max_requests: int, window_seconds: float = 60.0) -> None:
        self._max = max_requests
        self._window = window_seconds
        self._hits: dict[uuid.UUID, deque[float]] = defaultdict(deque)

    def allow(self, key: uuid.UUID, now: float | None = None) -> bool:
        """Record a request for ``key`` and say whether it is within the limit."""
        moment = time.monotonic() if now is None else now
        hits = self._hits[key]
        while hits and moment - hits[0] >= self._window:
            hits.popleft()
        if len(hits) >= self._max:
            return False
        hits.append(moment)
        return True
