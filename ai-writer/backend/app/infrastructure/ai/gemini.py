"""Google Gemini adapter (REST ``generateContent``). Uses the key from backend/.env only."""

import base64

import httpx
from pydantic import SecretStr

from app.infrastructure.ai.base import AiOutputTooLongError, AiProviderError

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


class GeminiProvider:
    name = "gemini"

    def __init__(
        self,
        api_key: SecretStr,
        model: str,
        timeout: float,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._client = client or httpx.AsyncClient(timeout=timeout)

    async def generate(self, *, system: str, prompt: str) -> str:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.7},
        }
        try:
            response = await self._client.post(
                f"{BASE_URL}/models/{self._model}:generateContent",
                headers={"x-goog-api-key": self._api_key.get_secret_value()},
                json=body,
            )
        except httpx.HTTPError as exc:
            raise AiProviderError(f"Gemini request failed ({type(exc).__name__}).") from exc

        if response.status_code != 200:
            raise AiProviderError(
                f"Gemini answered with HTTP {response.status_code}{_why(response)}.",
                status=response.status_code,
            )
        return _extract_text(response)

    async def read_file(self, *, system: str, prompt: str, data: bytes, mime_type: str) -> str:
        """Send a PDF or picture with an instruction (used for OCR). The file goes to Google."""
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {
                            "inlineData": {
                                "mimeType": mime_type,
                                "data": base64.b64encode(data).decode(),
                            }
                        },
                        {"text": prompt},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.0},
        }
        try:
            response = await self._client.post(
                f"{BASE_URL}/models/{self._model}:generateContent",
                headers={"x-goog-api-key": self._api_key.get_secret_value()},
                json=body,
            )
        except httpx.HTTPError as exc:
            raise AiProviderError(f"Gemini request failed ({type(exc).__name__}).") from exc
        if response.status_code != 200:
            raise AiProviderError(
                f"Gemini answered with HTTP {response.status_code}{_why(response)}.",
                status=response.status_code,
            )
        if _finish_reason(response) == "MAX_TOKENS":
            raise AiOutputTooLongError("Gemini stopped early: the answer was too long.")
        return _extract_text(response, allow_empty=True)

    async def aclose(self) -> None:
        await self._client.aclose()


def _why(response: httpx.Response) -> str:
    """Google's own explanation, only for key/permission/model problems (HTTP 400/401/403/404).

    Those messages describe the key or the model, never the document text. For every other
    status (for example 500) the body is ignored, because it could echo parts of the request.
    """
    if response.status_code not in {400, 401, 403, 404}:
        return ""
    try:
        error = response.json()["error"]
        status = str(error.get("status", ""))[:40]
        message = " ".join(str(error.get("message", "")).split())[:200]
    except (ValueError, KeyError, TypeError, AttributeError):
        return ""
    return f" ({status}: {message})" if status or message else ""


def _finish_reason(response: httpx.Response) -> str:
    try:
        return str(response.json()["candidates"][0].get("finishReason", ""))
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        return ""


def _extract_text(response: httpx.Response, *, allow_empty: bool = False) -> str:
    try:
        payload = response.json()
        parts = payload["candidates"][0]["content"]["parts"]
        text = "".join(part.get("text", "") for part in parts).strip()
    except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
        raise AiProviderError("Gemini answered with an unexpected response.") from exc
    if not text and not allow_empty:
        # Blocked by safety filters or an empty completion.
        raise AiProviderError("Gemini returned no text.")
    return text
