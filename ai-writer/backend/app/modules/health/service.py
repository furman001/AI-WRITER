"""Readiness evaluation."""

from dataclasses import dataclass

from app.infrastructure.db import Database


@dataclass(frozen=True)
class ReadinessReport:
    checks: dict[str, bool]

    @property
    def ready(self) -> bool:
        return all(self.checks.values())


async def check_readiness(database: Database) -> ReadinessReport:
    """Verify every dependency required to serve traffic. Currently: PostgreSQL."""
    return ReadinessReport(checks={"database": await database.ping()})
