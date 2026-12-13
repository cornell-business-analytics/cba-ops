"""Keeping track of where alumni work."""
from datetime import datetime, timezone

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
