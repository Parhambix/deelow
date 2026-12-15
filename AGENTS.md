# Deelow engineering rules

## Product and brand
- Deelow is an invite-only, adult, event-based dating platform. Real-world events are the center of discovery; do not add global swipe discovery.
- Read `Deelow-Brand-Book-FA.pdf` before changing identity decisions. Keep its dark editorial direction, contemporary Iranian adult imagery, approved Hidden Connection logo idea, official slogan `مچ شدن در دنیای واقعی`, and terminology.
- French Blue `#474A89` is the primary interaction color. Brand colors and semantic tokens live in the design system; do not scatter raw values through components.
- Customer-facing UI is natural Persian, RTL, dark-only, and displays dates in the Persian calendar and prices in Toman. Backend timestamps are UTC; display in Asia/Tehran.
- Do not invent confirmed event operations, venue, price, capacity, payment credentials, or user data. `بستی مچ` remains draft until these are configured.

## Architecture
- Frontend: React, strict TypeScript, Vite, Tailwind, React Router, TanStack Query, Zustand, Radix UI, Vaul, Motion, React Hook Form, Zod, Lucide SVGs, Workbox PWA.
- Backend: FastAPI, Pydantic, SQLAlchemy async, Alembic, PostgreSQL, Redis, WebSocket, Celery, Argon2id, WebAuthn.
- Use a modular monolith. PostgreSQL is authoritative for durable data. Redis is not authoritative for messages, payments, bookings, users, or matches.
- Add schema changes through Alembic migrations. Never run destructive automatic production schema sync.
- Do not add secrets, `.env` files, real payment details, or production data to Git.
- Keep the legacy implementation out of the active application. The repository history and the dated pre-rebuild archive are the rollback path.

## Assets and privacy
- Serve normal photographs and raster interface assets as WebP; use SVG for logos, marks, icons, and patterns. PNG is reserved for required PWA compatibility icons.
- Do not use externally hosted fonts. If licensed Peyda WOFF2 is unavailable, keep the documented local fallback until supplied.
- Never expose private profile media, payment receipts, exact birth dates, contact details, blocked-user state, or restricted event locations.
- Do not log passwords, OTPs, session values, private messages, or receipt contents.

## Workflow
- Keep modules typed, small, accessible, and testable. Enforce authorization in the backend.
- Use transactions and idempotency for invitation redemption, capacity, payment review, matching, and messaging.
- Run checks relevant to the change and report what was or was not verified. Never claim device-specific behavior without a device test.
- Do not deploy or touch production services unless the user explicitly asks.
