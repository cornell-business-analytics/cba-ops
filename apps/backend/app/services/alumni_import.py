"""Read an alumni spreadsheet (any column layout) with Claude and turn it into rows."""
import json

import anthropic
import structlog
from fastapi import HTTPException

from app.core.config import settings
from app.schemas.alumni import AlumnusImportRow

logger = structlog.get_logger()

MODEL = "claude-opus-5-5"

SYSTEM = """You turn a spreadsheet of Cornell Business Analytics (CBA) alumni into clean records.

The CSV can have any column names, order and formatting: combined or split name columns, \
"Class of '24" style years, several emails in one cell, messy capitalisation. Return one record \
per person in the file:
- name: their full name, tidied (e.g. "smith, jane" -> "Jane Smith").
- cornell_email: their @cornell.edu address, lowercased, else null.
- personal_email: another email address for them, lowercased, else null.
- grad_year: four-digit graduation year ("'24", "2024", "Class of 2024" -> "2024"), else null.
- last_role_title: their role in CBA (e.g. "Project Manager"), else null.
- major: as written, else null.
- location: where they live now. US: "City, ST" with the two-letter state ("NYC" -> \
"New York, NY"). Elsewhere: "City, Country". Null if not given.
- current_company, current_title: where they work now and their role there, else null.
- current_industry: the industry of their current job in a word or two (e.g. "Consulting", \
"Finance", "Tech", "Quant trading", "Healthcare", "Grad school"), taken from the file or obvious \
from the company; null if unclear.
- past_jobs: earlier jobs or internships listed for them, most recent first, as \
{company, title}; empty if none.
- linkedin_url: their LinkedIn profile URL, else null.
- notes: anything else in the row worth keeping, in a few words, else null.

Copy values from the file; never guess or invent one (use null). Skip header, blank and \
total rows, and rows that clearly aren't a person. Add a short warning for anything a person \
should double-check, such as a skipped row or two people who look like the same person."""

_NULLABLE = {"anyOf": [{"type": "string"}, {"type": "null"}]}
_FIELDS = [
    "name", "cornell_email", "personal_email", "grad_year", "last_role_title", "major",
    "current_company", "current_title", "current_industry", "location", "linkedin_url", "notes",
]
_PAST_JOB = {
    "type": "object",
    "properties": {"company": _NULLABLE, "title": _NULLABLE},
    "required": ["company", "title"],
    "additionalProperties": False,
}
SCHEMA = {
    "type": "object",
    "properties": {
        "alumni": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    **{f: ({"type": "string"} if f == "name" else _NULLABLE) for f in _FIELDS},
                    "past_jobs": {"type": "array", "items": _PAST_JOB},
                },
                "required": [*_FIELDS, "past_jobs"],
                "additionalProperties": False,
            },
        },
        "warnings": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["alumni", "warnings"],
    "additionalProperties": False,
}


async def parse_alumni_csv(csv_text: str) -> tuple[list[AlumnusImportRow], list[str]]:
    """Ask Claude to read the CSV. Raises HTTPException with a readable message on failure."""
    if not settings.ANTHROPIC_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="CSV import isn't set up yet: add ANTHROPIC_API_KEY to the backend's environment.",
        )
    client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)
    try:
        # Streaming: a long sheet can produce a long answer.
        async with client.beta.messages.stream(
            model=MODEL,
            max_tokens=64000,
            system=SYSTEM,
            messages=[{"role": "user", "content": f"<csv>\n{csv_text}\n</csv>"}],
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
            # If the model declines, the API retries on a fallback model in the same call.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            message = await stream.get_final_message()
    except anthropic.AuthenticationError:
        raise HTTPException(status_code=503, detail="The ANTHROPIC_API_KEY on the backend was rejected.")
    except anthropic.RateLimitError:
        raise HTTPException(status_code=503, detail="Claude is rate-limited right now. Try again in a minute.")
    except anthropic.APIStatusError as exc:
        logger.warning("alumni_import_claude_error", status=exc.status_code, request_id=exc.request_id)
        raise HTTPException(status_code=502, detail=f"Claude couldn't read the file ({exc.status_code}).")
    except anthropic.APIConnectionError:
        raise HTTPException(status_code=502, detail="Couldn't reach Claude. Try again.")

    if message.stop_reason == "max_tokens":
        raise HTTPException(status_code=422, detail="That file is too big to read in one go. Split it into smaller CSVs.")
    if message.stop_reason == "refusal":
        raise HTTPException(status_code=422, detail="Claude declined to read this file.")

    text = next((b.text for b in message.content if b.type == "text"), "")
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        raise HTTPException(status_code=502, detail="Claude's answer wasn't readable. Try again.")

    rows: list[AlumnusImportRow] = []
    warnings = [str(w) for w in data.get("warnings", [])]
    for i, raw in enumerate(data.get("alumni", []), start=1):
        try:
            rows.append(AlumnusImportRow.model_validate(raw))
        except ValueError:
            # e.g. a malformed email: keep the person, drop the bad emails, and say so.
            raw = {**raw, "personal_email": None, "cornell_email": None}
            try:
                rows.append(AlumnusImportRow.model_validate(raw))
                warnings.append(f"{raw.get('name') or f'Row {i}'}: an email address looked invalid and was left blank.")
            except ValueError:
                warnings.append(f"Row {i} was skipped: it couldn't be read.")
    return rows, warnings
