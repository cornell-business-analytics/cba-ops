# CBA Platform

The website and internal operations tool for [Cornell Business Analytics](https://www.cornellbusinessanalytics.org).

| | URL | Hosting |
|---|---|---|
| Public website | https://www.cornellbusinessanalytics.org | Vercel (`cba-website`) |
| Ops tool | https://cba-ops.vercel.app | Vercel (`cba-ops`) |
| API | https://cba-ops-production.up.railway.app | Railway (project `CBA-ops`, service `cba-ops`) |

## What's in it

**Public website** (`apps/website`): home, about (with company logos), team directory with individual member pages (members studying abroad get their own section), events, recruitment info, client work and services, a contact form, and an alumni "stay in touch" form. Content comes from the API, with hardcoded fallbacks, and pages refresh on demand when something changes in the ops tool.

**Ops tool** (`apps/frontend`): the internal dashboard for club members and leadership.
- **Dashboard:** shortcuts to your profile, your coffee chats and (directors and up) alumni, plus upcoming events.
- **Members:** a directory with search and filters for cohort and position (E-Board / Director / PM / Analyst), plus profiles and headshot upload with cropping.
  - Members request edits to their own profile, and directors approve them. Each member has at most one pending request; new edits merge into it and the latest value wins.
  - Directors and above can edit profiles directly.
  - Members can be marked as studying abroad, which moves them to their own section on the website.
- **Access:** an allow-list of emails that can sign in, and role management.
- **Recruitment:** two parts.
  - **Coffee chats:** import applicants from Google Sheets, pair them with members, and send pairing and rejection emails through Gmail.
    - Each member scores their own chats on **My Coffee Chats**: a 1–3 score and comments, or "chat didn't happen". Chats are grouped by cycle into sections that start collapsed, with a "to score" count on each; closed cycles are read-only. Only recruitment leads see the scores.
    - E-board can reset a cycle's unscored chats in one go.
  - **Application cycles:** pick a cycle, then import candidates from a sheet, set up interview rounds, advance or reject in bulk with emails, and generate the deliberation deck (`.pptx`).
- **Events:** create and edit events and the recruitment steps shown on the website.
- **Website CMS:** a block-based page editor with draft → review → publish.
- **Design requests:** members ask for website changes. A director approves, a GitHub Actions agent (Claude Code) makes the change and opens a PR, and the director merges it from the ops tool. See `CLAUDE.md` for how it works.
- **Alumni:** graduate a class (or one member) into the alumni database. Each alum gets a "stay in touch" email linking to a form on the website where they keep their role, company, industry, location and personal email up to date. The page has a US map of where alumni live, filters, and CSV export. Directors and up only.
- **Analytics:** member counts, coffee chat totals, and graduation year and major breakdowns.
- **Diversity data:** members can privately self-report diversity info on their profile. Only they can see their answers; e-board sees totals on Analytics (small groups hidden) and can enter its own estimate to compare against.

**Interface:** a collapsible sidebar with a sliding highlight, light and dark themes, Poppins throughout, and a command menu (⌘K / Ctrl+K, or `/`) for jumping to any page or member.

**Semesters** change by date: **Dec 20** starts the next Spring and **Aug 1** starts Fall (`apps/frontend/lib/semester.ts` and `apps/backend/app/core/semester.py`). Cohorts, recruitment cycles and graduating seniors are still set up by hand each semester.

Roles, from least to most access: `member` < `pm` < `director` < `recruitment` < `eboard`.

## Stack

| Layer | Technology |
|---|---|
| Public site | Next.js 15 (App Router), Tailwind CSS |
| Ops tool | Next.js 15, React 19, shadcn/ui (Radix), TanStack Query, NextAuth v5, sonner (toasts), d3-geo (alumni map) |
| API | FastAPI (Python 3.11+), async SQLAlchemy 2.0, asyncpg, Alembic |
| Database | PostgreSQL 18 (Railway) |
| Cache / rate limiting | Redis 8 (Railway), slowapi |
| Auth | Google SSO (Cornell accounts) → backend RS256 JWT |
| Google APIs | Gmail (sending), Sheets and Drive (imports), using OAuth only through Google Cloud |
| File storage | Cloudflare R2, private bucket; every image is served through the API, and applicant photos use signed URLs |
| Monorepo | pnpm 10 workspaces + Turborepo |

## Repo layout

```
apps/
  backend/    FastAPI API (app/modules/ops = ops tool, app/modules/web = public site)
  frontend/   Ops tool (Next.js, port 3000)
  website/    Public website (Next.js, port 3001)
  e2e/        Playwright tests (not run in CI; see .github/workflows/ci.yml)
packages/
  types/      Shared TypeScript types (@cba/types)
  ui/         Shared React components (@cba/ui)
  config/     Shared tsconfig / eslint / prettier config
infra/        docker-compose for local Postgres, Redis and Jaeger
docs/         Architecture, handover, ADRs, website spec
.railway/     Railway infrastructure-as-code (railway.ts)
.github/      CI and the design-request agent workflow
```

## Local development

Requirements: Node 20+, pnpm 10, [uv](https://docs.astral.sh/uv/) (Python), Docker.

```bash
make bootstrap   # pnpm install + uv sync + start Postgres/Redis in Docker + run migrations
make dev         # run everything: frontend :3000, website :3001, backend :8000
```

Local Docker runs the same versions as production (Postgres 18, Redis 8). If you previously ran the old Postgres 16 setup, the first `make bootstrap` creates a fresh database volume; your old one is left untouched and can be removed with `docker volume ls` and then `docker volume rm`.

Or start one app at a time:

```bash
make dev-backend     # cd apps/backend && uv run uvicorn app.main:app --reload --port 8000
make dev-frontend    # pnpm --filter @cba/frontend dev
make dev-website     # pnpm --filter @cba/website dev
```

**Environment files:**
- `apps/backend/.env`: copy from `apps/backend/.env.example`.
- `apps/frontend/.env.local`: copy from `apps/frontend/.env.example`. Sign-in fails with a `MissingSecret` error until the secret is set.
- `apps/website/.env.local`: `NEXT_PUBLIC_API_URL`, `API_URL`, `REVALIDATE_SECRET` and `NEXT_PUBLIC_OPS_URL`. There's no example file.

See `docs/handover.md` for what each secret is and where the real values are kept. Never commit them.

**Database migrations:**

```bash
make migrate          # upgrade to head
make migrate-create   # new autogenerated migration
make migrate-down     # roll back one
```

Production runs `alembic upgrade head` automatically before every deploy.

## Tests and CI

```bash
make test-backend    # pytest
make test-frontend   # vitest
pnpm turbo lint typecheck
```

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, frontend tests, and backend tests against Postgres 18 and Redis 8 on every push and PR to `main`.

## Deployment

- **Frontend and website:** Vercel deploys automatically on push to `main`.
- **Backend:** Railway deploys `apps/backend` automatically on push to `main`, building from its Dockerfile. Each deploy runs migrations first, then checks `/health`.
- **Railway config:** the service config lives in `.railway/railway.ts`. Railway does **not** read it on deploy. After changing it, run `railway config plan` and then `railway config apply`. Environment variables are managed in the Railway dashboard, not in this file.

## Docs

- [`docs/architecture.md`](docs/architecture.md): how the system fits together
- [`docs/handover.md`](docs/handover.md): who owns which credentials, where secrets live, and how to rotate them
- [`docs/adrs/`](docs/adrs): architecture decision records
- [`docs/website/`](docs/website): website spec and content model
- [`CLAUDE.md`](CLAUDE.md): context for AI agents: a page-to-file map, code conventions, commit/PR rules, and the design-request flow

## Dev agent

`agent.py` is a small local CLI agent that can read, search and edit this codebase using the Claude API.

```bash
pip install anthropic
export ANTHROPIC_API_KEY=...
python agent.py "your task or question"
```

---

## Current state (December 2026)

### Live
- Public website on the custom domain, including team pages (with a studying-abroad section), events, recruitment, services, the alumni stay-in-touch form, and a working contact form. Contact messages are saved to the database and emailed to the club inbox, with a spam trap and a limit of 5 per hour per visitor.
- Ops tool with Google SSO.
  - Member directory with position filter, merged profile edit requests, and studying-abroad status.
  - CMS, events, design-request agent.
  - Coffee-chat funnel (Sheets import, pairing, Gmail) with in-app scoring on My Coffee Chats.
  - Application cycles with a cycle picker and the delib deck generator.
  - Alumni database with stay-in-touch emails and a US map.
  - Private self-reported diversity data with an e-board-only summary on Analytics.
  - Collapsible sidebar, dark mode, ⌘K command menu, and a shortcuts dashboard.
- Consistent loading and feedback across the ops tool: spinner buttons that keep their size, success and error toasts, and skeleton placeholders.
- All images go through the API proxy (the R2 bucket is private), and applicant photos are signed.
- Security fixes: signed state for the Gmail connection flow; candidate data restricted to director and above; rate limits apply per visitor, using the real client IP behind Railway's proxy.
- CI is green on `main`, Railway is on infrastructure-as-code, and backend builds are pinned by `uv.lock`.

### Next up
- **Recruitment decider:** the club is designing a new applicant decider. The earlier in-app plan was dropped, so wait for that design before building. Formal-pipeline scoring tables exist but are empty in production.
- Redis is used for caching and rate limiting. The RQ background worker (`app/workers/worker.py`) is still a placeholder, so emails send inline during the request.
- The e2e Playwright suite needs reworking before it can go back into CI.
