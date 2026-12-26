# Release gate — Research Navigator

## Reproduce locally (Node.js 24, synthetic fixtures only)
```sh
npm ci
npm test
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-anon \
SUPABASE_SERVICE_ROLE_KEY=synthetic-service \
NEXT_TELEMETRY_DISABLED=1 npm run build
npm run test:release
```
The HTTP smoke test starts a local Next.js production server and a fake Supabase/Anthropic endpoint. It tests authenticated access, 30 unauthenticated method/route combinations, cross-owner project/paper access, consent, upload length, server shutdown disabled, quota errors and one successful co-reading result including rejection of an invented quote. No real credentials or research material are needed. Ports 3100 and 54321 must be free.

## Before promotion
- Determine the current application host/local installation and target Supabase project; verify backup/rollback and current deployment commit.
- Apply `supabase/migrations/004_research_security.sql` first in a disposable test database; compare existing production policy and function grants before applying to production. Back up production first. Never use a production database to run synthetic integration tests.
- Verify actual sign-in and the intended research account's entitlement (review/advisor are Pro); confirm existing projects/papers load and backup export works. Use an innocuous synthetic manuscript and a short public abstract for initial live provider checks. Do not use unpublished manuscripts until the author confirms data handling.
- Confirm the configured Claude model IDs and API account permissions, review model return and source checks; test both review/advisor with real search and source verification, including no-results paths. The simulated provider does not prove model quality or live availability.
- Default cap is 60 upstream Anthropic calls per user per UTC calendar month; attempts count, review/advisor may each use two calls. DB counter failure stops AI calls. No auto retries, no premium fallback. This is not a monetary cap; review provider-side spend settings separately.
- No claim of full-text review from abstract-only retrieval. AI feedback cannot guarantee acceptance; the author verifies evidence and owns the conclusion. Save temporary dialogue separately before leaving; backup covers registered records, not unsaved drafts.
- Smoke-test actual login, search, PDF/DOCX/text extraction, project operations, author-led workspace, reviewer-response workflow and export after staging deployment. Promote only after all pass.

## Optional isolated PostgreSQL migration smoke
Install PGlite without changing package or lockfile: `npm install --no-save --package-lock=false @electric-sql/pglite`, then `node tests/release-db-smoke.mjs`. Seven checks exercise actual PostgreSQL RLS and function privileges using synthetic records (not a Supabase production schema).
