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
- User session tokens and their two cookies expire after 14 days. A valid session check for an active account renews both cookies; the frontend checks on app open, resume/reconnect and every five minutes in the foreground. Network errors do not establish logout. Admin sessions retain their independently configured shorter lifetime.
- Keep the production `APP_SECRET_KEY` stable across releases and replicas. Changing it invalidates existing signed sessions. A previously expired 24-hour session cannot be renewed and requires a fresh login.
- No credentials or payment destination are included in this repository.

## Not yet implemented

Secure opaque sessions, CSRF, rate limits, Argon2id account lifecycle, invitation abuse prevention, WebAuthn, private object-store delivery, moderation audit trails, upload validation/conversion, secret rotation, CSP tuning, dependency scanning, backup encryption/retention, and security review remain launch blockers.
