# Architecture

Deelow is a modular monolith. The Vite/React PWA and FastAPI API are separately built from this repository and communicate through versioned `/api/v1` routes. PostgreSQL is the durable source of truth. Redis is used for ephemeral/cache/worker concerns only; persistent entities remain in PostgreSQL.

## Modules

The API starts with `core` (settings, DB session, Redis and Celery), `events` (public event discovery), and health endpoints. Planned domains follow the product boundaries: auth, users, invitations, profiles/media, events, bookings, payments, likes, matches, chat, notifications, moderation and admin.

## Data and transactions

SQLAlchemy async sessions are injected per request. Schema evolution is through Alembic. PostgreSQL constraints and transactions will protect invite redemption, capacity reservations, payment review, matching and message persistence. Redis keys include the `deelow:v1` prefix; the current event-list cache is public-only, cache-aside, bounded by a short TTL with jitter, and uses a short fill lock. Authenticated/private data is never placed in a shared public cache.

## Frontend

React Router owns route navigation. TanStack Query owns remote server state; Zustand is reserved for small cross-route client state. Feature code lives under `src/features`; reusable presentation lives under `src/components`. Global visual tokens are in `src/styles/global.css`. The PWA uses a prompted update lifecycle and never precaches private API responses.

## Request contract

The API uses `/api/v1`, Pydantic response models, request IDs, and stable error objects. Liveness is independent of dependencies; readiness checks PostgreSQL and Redis. OpenAPI docs are enabled outside production.
