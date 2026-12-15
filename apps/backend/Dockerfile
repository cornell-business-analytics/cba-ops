FROM python:3.11-slim

RUN pip install --no-cache-dir uv

WORKDIR /app
# Precompile bytecode at build time so the first requests after a deploy aren't
# paying for it; copy (not hardlink) since the uv cache isn't in the image.
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy

# Dependencies first, in their own layer: code-only changes reuse it.
# --frozen installs exactly what uv.lock says (fails if it's out of date).
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .
RUN uv sync --frozen --no-dev

EXPOSE 8000
CMD ["uv", "run", "--no-sync", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
