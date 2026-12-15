"""CBA semesters, by date.

    Dec 20 - Jul 31  -> Spring (the Spring that starts in the new year)
    Aug 1  - Dec 19  -> Fall

Keep in sync with apps/frontend/lib/semester.ts.
"""
from datetime import datetime


def semester_start(now: datetime) -> datetime:
    """When the semester containing `now` began (same timezone as `now`)."""
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if (now.month, now.day) >= (12, 20):
        return midnight.replace(month=12, day=20)
    if now.month >= 8:
        return midnight.replace(month=8, day=1)
    return midnight.replace(year=now.year - 1, month=12, day=20)
