from pydantic import BaseModel


class FeatureStatus(BaseModel):
    """A planned product capability and whether it is available in this build."""

    key: str
    available: bool
    planned_phase: int


class WorkspaceOverview(BaseModel):
    app_name: str
    version: str
    environment: str
    api_version: str
    features: list[FeatureStatus]
