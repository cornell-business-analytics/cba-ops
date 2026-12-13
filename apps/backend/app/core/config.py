from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    # App
    APP_ENV: str = "development"
    DEBUG: bool = True

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/cba"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Auth / JWT (RS256)
    JWT_PRIVATE_KEY: str = ""
    JWT_PUBLIC_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # Google OAuth
    GOOGLE_CLIENT_ID: str = ""
    ALLOWED_HD: str = "cornell.edu"

    # ISR revalidation secret (shared with apps/website)
    REVALIDATE_SECRET: str = "dev-revalidate-secret"
    WEBSITE_URL: str = "http://localhost:3000"
    # Public address of the club website, used in links emailed to people
    # (WEBSITE_URL above may be a Vercel deployment URL used for revalidation).
    PUBLIC_WEBSITE_URL: str = "https://cornellbusinessanalytics.org"
    # Claude API key, used to read uploaded alumni CSVs. Import is disabled when unset.
    ANTHROPIC_API_KEY: str = ""

    # CORS
    ALLOWED_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://localhost:3001",
    ]

    # Reverse proxies whose X-Forwarded-For we trust, so request.client is the real visitor.
    # Railway's edge reaches the container from its internal CGNAT range (100.64.0.0/10).
    # Without this, every request looks like it comes from the proxy and per-IP rate limits
    # (e.g. Google sign-in at 10/minute) become one bucket shared by the whole club.
    TRUSTED_PROXY_IPS: str = "100.64.0.0/10,127.0.0.1"

    # Sentry
    SENTRY_DSN: str = ""
    SENTRY_TRACES_SAMPLE_RATE: float = 0.2

    # OpenTelemetry
    OTEL_EXPORTER_OTLP_ENDPOINT: str = "http://localhost:4317"

    # Gmail OAuth (for coffee chat emails)
    GMAIL_CLIENT_ID: str = ""
    GMAIL_CLIENT_SECRET: str = ""
    GMAIL_REDIRECT_URI: str = "http://localhost:8000/ops/v1/recruitment/gmail-callback"

    # Cloudflare R2 (S3-compatible)
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = "cba-assets"
    R2_PUBLIC_URL: str = "http://localhost:9000/cba-assets"  # CDN or public bucket URL
    # Publicly reachable URL of this API server — used to rewrite headshot URLs
    # so images are proxied through the backend (credentials-based R2 fetch)
    # instead of served directly from R2. Set to the Railway deployment URL in
    # production, e.g. https://cba-ops-production.up.railway.app
    API_BASE_URL: str = ""

    # GitHub (design-request AI agent — see docs/handover.md for credential ownership)
    GITHUB_TOKEN: str = ""
    GITHUB_REPO_OWNER: str = "cornell-business-analytics"
    GITHUB_REPO_NAME: str = "cba-ops"
    GITHUB_WORKFLOW_FILE: str = "design-agent.yml"
    DESIGN_AGENT_WEBHOOK_SECRET: str = ""

    # Vercel's "Protection Bypass for Automation" secret. Preview deployments sit
    # behind Vercel Authentication, so the preview link the ops tool hands a
    # reviewer shows a Vercel login wall unless they happen to have an account
    # with access to the project — which club members do not. Setting this makes
    # the surfaced link carry its own bypass so any reviewer can open it, while
    # previews stay closed to anyone without the link. See docs/handover.md.
    VERCEL_PROTECTION_BYPASS_SECRET: str = ""

    # Check names that must be present AND green before a design request can be
    # merged — job `name:` values from .github/workflows/ci.yml, e.g.
    # "Lint,Typecheck,Test Backend".
    #
    # Empty by default, which means "gate on whatever checks actually report".
    # Today that is the Vercel deployments, so a design request stays mergeable
    # as soon as its preview builds — the long-standing behaviour.
    #
    # Setting this makes the gate fail closed: a named check that never reports
    # blocks the merge instead of being treated as no objection. Worth turning
    # on if the CI workflow is running and you want merges to depend on it,
    # since a disabled or renamed workflow otherwise goes unnoticed.
    REQUIRED_CI_CHECKS: str = ""

    @property
    def required_ci_checks(self) -> list[str]:
        return [name.strip() for name in self.REQUIRED_CI_CHECKS.split(",") if name.strip()]


settings = Settings()
