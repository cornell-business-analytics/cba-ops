"""The delib deck builds, and colours each interview score by how good it is."""
import io
import uuid
from types import SimpleNamespace

from pptx import Presentation

from app.modules.ops import delib


class _Fake(SimpleNamespace):
    """Any field the test doesn't set reads as None, like an empty DB column."""

    def __getattr__(self, name):
        return None


def _candidate(scores):
    return _Fake(
        id=uuid.uuid4(), name="Ada Lovelace", net_id="al1",
        status=SimpleNamespace(value="applied"), interview_scores=scores, coffee_chats=[],
    )


def _score(cat, member, numeric=None, ynm=None):
    return SimpleNamespace(category_id=cat, member_id=member, numeric_score=numeric,
                           ynm_score=ynm, comments=None)


def test_scores_are_coloured():
    cat, m1, m2, m3 = (uuid.uuid4() for _ in range(4))
    cand = _candidate([_score(cat, m1, numeric=4.5), _score(cat, m2, ynm="N"), _score(cat, m3)])
    prs = Presentation()
    prs.slide_width, prs.slide_height = delib.SLIDE_W, delib.SLIDE_H
    delib._build_slide(prs, cand, {m1: "Gus", m2: "Lin", m3: "Ola"}, {cat: "Social fit"}, None, 1, 1)
    prs.save(io.BytesIO())  # the deck must serialise

    runs = {
        r.text: r for shape in prs.slides[0].shapes if shape.has_text_frame
        for p in shape.text_frame.paragraphs for r in p.runs
    }
    assert runs["4.5"].font.color.rgb == delib.SCORE_Y
    assert runs["N"].font.color.rgb == delib.SCORE_N
    assert runs["—"].font.color.rgb == delib.MID
    assert runs["Gus   "].font.color.rgb == delib.DARK
