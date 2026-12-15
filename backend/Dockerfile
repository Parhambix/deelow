FROM python:3.13.16-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
RUN groupadd --system --gid 10001 deelow && useradd --system --uid 10001 --gid deelow --create-home deelow
COPY pyproject.toml ./
RUN pip install --no-cache-dir .
COPY app ./app
COPY migrations ./migrations
COPY alembic.ini ./
RUN mkdir -p /var/lib/deelow/media /var/lib/deelow/private-profile-photos /var/lib/deelow/private-event-receipts && chown -R deelow:deelow /var/lib/deelow && chmod 700 /var/lib/deelow/private-profile-photos /var/lib/deelow/private-event-receipts
USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]

FROM runtime AS test
USER root
RUN pip install ".[dev]"
COPY tests ./tests
USER 10001:10001

FROM runtime AS final

