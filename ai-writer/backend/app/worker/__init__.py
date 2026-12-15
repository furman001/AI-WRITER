"""The job worker: composes the files, jobs and documents modules (ADR 0029).

It lives beside ``api`` (not inside a module) because one job touches several modules, and
modules never import each other.
"""

from app.worker.runner import process_next_job, run_forever

__all__ = ["process_next_job", "run_forever"]
