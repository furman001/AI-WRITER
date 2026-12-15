from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

AiAction = Literal["improve", "summarize", "translate_to_urdu", "translate_to_english", "continue"]


class TransformRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: AiAction
    # The length limit is enforced in the service (it comes from settings).
    text: str = Field(min_length=1)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("There is no text to work on.")
        return value


class TransformResult(BaseModel):
    action: AiAction
    suggestion: str
