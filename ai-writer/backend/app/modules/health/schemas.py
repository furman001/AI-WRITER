from typing import Literal

from pydantic import BaseModel


class LivenessStatus(BaseModel):
    status: Literal["ok"]


class ReadinessStatus(BaseModel):
    status: Literal["ready"]
    checks: dict[str, Literal["ok"]]
