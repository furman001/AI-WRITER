"""Enforce the module dependency direction: api -> modules -> infrastructure -> core."""

import ast
from pathlib import Path

import pytest

APP_DIR = Path(__file__).resolve().parents[1] / "app"

# layer -> layers it may import from (besides itself)
ALLOWED: dict[str, set[str]] = {
    "core": set(),
    "infrastructure": {"core"},
    "modules": {"core", "infrastructure"},
    "api": {"core", "infrastructure", "modules"},
    # The worker composes several modules for one job, like api does for one request.
    "worker": {"core", "infrastructure", "modules"},
    "main": {"api", "core", "infrastructure", "modules", "worker"},
}


def _layer_of(path: Path) -> str:
    relative = path.relative_to(APP_DIR)
    return relative.parts[0].removesuffix(".py")


def _imported_layers(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    layers: set[str] = set()
    for node in ast.walk(tree):
        names: list[str] = []
        if isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names = [node.module]
            if node.module == "app":
                names = [f"app.{alias.name}" for alias in node.names]
        elif isinstance(node, ast.Import):
            names = [alias.name for alias in node.names]
        for name in names:
            parts = name.split(".")
            if parts[0] == "app" and len(parts) > 1:
                layers.add(parts[1])
    return layers & set(ALLOWED)


def _python_files() -> list[Path]:
    return sorted(p for p in APP_DIR.rglob("*.py") if p.parent != APP_DIR or p.name == "main.py")


@pytest.mark.parametrize("path", _python_files(), ids=lambda p: str(p.relative_to(APP_DIR)))
def test_layer_imports_follow_dependency_direction(path: Path) -> None:
    layer = _layer_of(path)
    allowed = ALLOWED[layer] | {layer}
    illegal = _imported_layers(path) - allowed

    assert not illegal, f"{path.relative_to(APP_DIR)} ({layer}) must not import from {illegal}"


def test_modules_do_not_import_each_other_directly() -> None:
    """A module may import its own package only; cross-module calls go through services later."""
    for path in (APP_DIR / "modules").rglob("*.py"):
        own_module = path.relative_to(APP_DIR / "modules").parts[0]
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                parts = node.module.split(".")
                if parts[:2] == ["app", "modules"] and len(parts) > 2:
                    assert parts[2] == own_module, f"{path.name} imports module {parts[2]}"
