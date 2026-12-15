"""Workspace overview use case."""

from app import __version__
from app.core.config import Settings
from app.modules.workspace.schemas import FeatureStatus, WorkspaceOverview

API_VERSION = "v1"

# Planned capabilities and the roadmap phase that delivers each one (docs/development-roadmap.md).
# ``available`` flips to True only when the feature actually ships.
PLANNED_FEATURES: tuple[tuple[str, int], ...] = (
    ("documents", 4),
    ("ai_writing", 5),
    ("editor", 6),
    ("files", 7),
    ("research", 8),
    ("export", 9),
)


# Features that have shipped. Everything else in PLANNED_FEATURES is still planned.
AVAILABLE_FEATURES = frozenset({"documents"})


def build_overview(settings: Settings) -> WorkspaceOverview:
    return WorkspaceOverview(
        app_name=settings.app_name,
        version=__version__,
        environment=settings.environment,
        api_version=API_VERSION,
        features=[
            FeatureStatus(key=key, available=key in AVAILABLE_FEATURES, planned_phase=phase)
            for key, phase in PLANNED_FEATURES
        ],
    )
