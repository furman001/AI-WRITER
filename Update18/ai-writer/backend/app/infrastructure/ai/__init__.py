"""AI provider adapters."""

from app.core.config import Settings
from app.infrastructure.ai.base import AiOutputTooLongError, AiProvider, AiProviderError
from app.infrastructure.ai.demo import DemoProvider
from app.infrastructure.ai.gemini import GeminiProvider


def build_ai_provider(settings: Settings) -> AiProvider | None:
    """The configured provider, or ``None`` when it cannot be used (no key)."""
    if settings.ai_provider == "demo":
        return DemoProvider()
    if settings.gemini_api_key is None:
        return None
    return GeminiProvider(
        settings.gemini_api_key, settings.gemini_model, settings.ai_timeout_seconds
    )


__all__ = [
    "AiOutputTooLongError",
    "AiProvider",
    "AiProviderError",
    "DemoProvider",
    "GeminiProvider",
    "build_ai_provider",
]
