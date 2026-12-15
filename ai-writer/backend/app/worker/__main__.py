"""Run the worker on its own:  python -m app.worker  (optional; the API runs one by default)."""

import asyncio
import contextlib
import signal

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.infrastructure.ai import GeminiProvider, build_ai_provider
from app.infrastructure.db import Database
from app.infrastructure.storage import build_storage
from app.worker.runner import run_forever


async def main() -> None:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.use_json_logs)
    database = Database(settings)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for name in ("SIGINT", "SIGTERM"):
        with contextlib.suppress(NotImplementedError, AttributeError):  # not on Windows
            loop.add_signal_handler(getattr(signal, name), stop.set)
    provider = build_ai_provider(settings)
    try:
        await run_forever(database, build_storage(settings), settings, stop, provider)
    finally:
        if isinstance(provider, GeminiProvider):
            await provider.aclose()
        await database.dispose()


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(main())
