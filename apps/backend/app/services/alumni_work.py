"""Keeping track of where alumni work."""
from datetime import datetime, timedelta, timezone

from app.models.alumni import Alumnus, AlumnusJob


def apply_work_change(alum: Alumnus, company: str | None, title: str | None) -> bool:
    """Set their current job. If it actually changed, the old one goes into
    their job history (when there was one). Returns whether anything changed."""
    if (company, title) == (alum.current_company, alum.current_title):
        return False
    now = datetime.now(timezone.utc)
    if alum.current_company or alum.current_title:
        alum.past_jobs.append(
            AlumnusJob(
                company=alum.current_company,
                title=alum.current_title,
                started_at=alum.work_updated_at,
                ended_at=now,
            )
        )
    alum.current_company, alum.current_title = company, title
    alum.work_updated_at = now
    return True


def replace_past_jobs(alum: Alumnus, jobs) -> None:
    """Set their past jobs to this list (most recent first). Entries that were
    already there keep their dates; empty entries are dropped."""
    existing = {(j.company, j.title): j for j in alum.past_jobs}
    now = datetime.now(timezone.utc)
    kept: list[AlumnusJob] = []
    for i, job in enumerate(j for j in jobs if j.company or j.title):
        old = existing.pop((job.company, job.title), None)
        if old is None:
            # ended_at orders the list; a second apart keeps the order given.
            old = AlumnusJob(company=job.company, title=job.title, ended_at=now - timedelta(seconds=i))
        kept.append(old)
    alum.past_jobs[:] = kept
