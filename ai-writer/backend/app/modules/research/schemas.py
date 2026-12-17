from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_SOURCES = 10


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=300)

    @field_validator("query")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Type something to search for.")
        return cleaned


class SearchResultOut(BaseModel):
    title: str
    url: str
    snippet: str
    site: str


class SearchOutput(BaseModel):
    query: str
    results: list[SearchResultOut]


class SourceIn(BaseModel):
    """A result the owner selected. It came from the browser, so it is untrusted text."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=300)
    url: str = Field(min_length=1, max_length=2000)
    snippet: str = Field(default="", max_length=1000)

    @field_validator("url")
    @classmethod
    def _http_only(cls, value: str) -> str:
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("A source address must start with http:// or https://.")
        return value


class AnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=500)
    sources: list[SourceIn] = Field(min_length=1, max_length=MAX_SOURCES)

    @field_validator("question")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Type a question.")
        return cleaned


class AnswerResult(BaseModel):
    answer: str
    # Numbers (1-based) of the sources the answer cites, in order.
    used: list[int]
