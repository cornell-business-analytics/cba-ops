"""Semesters flip on Dec 20 (to Spring) and Aug 1 (to Fall)."""
from datetime import datetime, timezone

import pytest

from app.core.semester import semester_start


def d(y, m, day, h=12):
    return datetime(y, m, day, h, tzinfo=timezone.utc)


@pytest.mark.parametrize(
    "now, start",
    [
        (d(2026, 12, 19), d(2026, 8, 1, 0)),   # last day of Fall
        (d(2026, 12, 20), d(2026, 12, 20, 0)), # Spring starts
        (d(2026, 12, 31), d(2026, 12, 20, 0)),
        (d(2027, 1, 15), d(2026, 12, 20, 0)),  # Spring carries into the new year
        (d(2027, 7, 31), d(2026, 12, 20, 0)),  # July is still Spring
        (d(2027, 8, 1), d(2027, 8, 1, 0)),     # Fall starts
        (d(2027, 10, 5), d(2027, 8, 1, 0)),
    ],
)
def test_semester_start(now, start):
    assert semester_start(now) == start
