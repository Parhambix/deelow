# Security and privacy

The product handles sensitive dating activity. Backend authorization—not hidden UI—is the enforcement boundary. Private profile media, exact birth dates, contact details, payment receipts, restricted event locations, block state and message content must never be made public or placed in unscoped cache entries.

## Current baseline

- Production OpenAPI docs are disabled.
- Readiness reports only dependency health; liveness does not depend on database or Redis.
- API requests receive generated request IDs. Exceptions are returned as generic localized errors without raw exception details.
- CORS origins are environment-configured.
- Redis has a bounded memory configuration and `noeviction` policy in Compose; Redis loss must not bypass security controls.
- Database and Redis have no host-published ports in Compose.
- Frontend service worker uses network-only for `/api/` and caches only versioned static assets plus explicitly public media paths.
- No credentials or payment destination are included in this repository.

## Not yet implemented

Secure opaque sessions, CSRF, rate limits, Argon2id account lifecycle, invitation abuse prevention, WebAuthn, private object-store delivery, moderation audit trails, upload validation/conversion, secret rotation, CSP tuning, dependency scanning, backup encryption/retention, and security review remain launch blockers.
