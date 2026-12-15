from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

UiLanguage = Literal["en", "ur"]
Theme = Literal["light", "dark", "system"]


class SettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ui_language: UiLanguage
    theme: Theme
    # False until the user has saved a preference at least once, so a brand-new account's
    # defaults never override the choice the user already made in their browser.
    is_customized: bool = False


class SettingsUpdate(BaseModel):
    """Partial update: only the fields that are sent are changed."""

    model_config = ConfigDict(extra="forbid")

    ui_language: UiLanguage | None = None
    theme: Theme | None = None


class MeOut(BaseModel):
    id: UUID
    email: str
    display_name: str | None
    created_at: datetime
    settings: SettingsOut
