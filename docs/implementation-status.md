# Implementation status

Last updated: 2026-11-30

## Rebuild milestone 1

- [x] Archive the pre-rebuild working tree and remove the legacy Flask/SQLite app from the active tree.
- [x] Preserve Git history and the supplied Brand Book.
- [x] Establish the React/TypeScript/Vite frontend foundation and RTL dark design system.
- [x] Add event-led navigation and honest empty states; no unconfigured event is advertised as real.
- [x] Add PWA manifest, offline shell and non-sensitive public-media cache strategy; authenticated API requests remain network-only.
- [x] Establish FastAPI health probes, async PostgreSQL access, Redis client boundaries, Celery worker configuration, and the first Alembic event migration.
- [x] Add local and production Compose topology. Production topology is configuration only and has not been deployed.
- [x] Add the requested `بستی مچ` event as an unpublished draft in the initial migration; price and capacity are intentionally unset.
- [x] Generate the frontend npm lockfile and run the production frontend build. A Python dependency lockfile is still outstanding.
- [x] Apply the event-cover and account/invitation Alembic migration locally; the API test suite has not been run.
- [x] Implement invite-only registration, email/password login, 18+ validation, signed sessions, onboarding, and one-use invitation redemption. Email verification and password-reset delivery are not configured.
- [x] Implement local admin password login, event create/edit/status, required WebP cover upload, and invitation issuance with signed sessions and CSRF protection.
- [ ] Implement bookings, payments, check-in, likes, matches, messaging, moderation, user management, and admin roles.
- [ ] Configure secure session/CSRF/rate-limit policy and passkey flows.
- [ ] Configure private object storage, image processing, push notifications, backups, monitoring, and restore drill.
- [ ] Validate CSP/TLS/nginx behavior and mobile PWA installation on real devices.

## Current executable slice

- Public event listing and event detail read only records in the `published` state.
- The customer UI can filter the public list by each of the three independent event stages; the selected stage is included in the TanStack Query key and API request.
- The API rejects unknown stage filters. Draft events, including the first-event seed, remain unavailable to public discovery.
- The local admin page is available at `/admin`; it can create and edit events, upload WebP covers, issue one-use invitation codes, and validates required publication fields. Mutation routes require an authenticated session and CSRF token.
- Registration requires a valid invitation, email, a 12-character password, date of birth, and explicit 18+ confirmation. Onboarding collects display name, city, and optional bio. Exact birth dates are never returned by the API.
- Event covers are required by the API schema and database. Admin uploads are center-cropped to 1600×900 (16:9) and converted to WebP in the browser before storage.
- Frontend strict TypeScript checking and the production build pass. Python source compilation passes. API tests and migration checks have not been run.
- Local PostgreSQL is running. Redis is not installed on the current Windows host, so readiness reports `not_ready` although liveness and event/admin API operations work.

## Unresolved supplied assets

- The PDF contains the approved Hidden Connection concept, but no standalone production master SVG was present. The current connected mark and wordmark are labeled provisional in source metadata and must be replaced with the approved master before public launch.
- Licensed Peyda WOFF2 files were not present. The UI uses local system font fallbacks; no external font CDN is used.
- The first event draft uses a generic Unsplash rooftop social photo as an illustrative cover; source and license details are in `docs/media-credits.md`. It does not assert a real venue or attendees. No profile photography is configured.

## Claims

No production performance, security audit, real-device installation, push delivery, payment workflow, or production deployment has been verified. Account verification/reset email, booking/payment, check-in, likes/matches, chat, moderation, and role-management modules remain unimplemented.
