# Repository and dependency rules

```text
src/
  app/                 App Router pages, layouts, API handlers
  contracts/           Zod request schemas and derived shared types
  domain/              Pure deterministic academic logic
  server/              Server-only auth, DB access, HTTP helpers
  proxy.ts             Session cookie refresh
  features/            Add per-feature services and forms as modules land
  components/ui/       Add reusable accessible primitives when consumed
  server/integrations/ Add provider adapters with the relevant feature
workers/               Future executable worker and job handlers
supabase/migrations/   Ordered, immutable applied SQL migrations
tests/                 Domain/contracts tests and SQL integration tests
docs/                  Authoritative architecture and compatibility contracts
```

Some paths above are planned, not empty placeholder implementations. Feature modules may import contracts/domain/UI/server helpers. Domain imports no React, Next, DB, AI or environment code. Contracts do not import feature code. Browser modules cannot import server or worker modules. Workers reuse domain calculations, never UI code. API routes remain thin adapters; all privileged operations have explicit ownership checks. No circular feature-to-feature imports: move genuinely shared logic into domain. Use schema-derived types; after migration generate Supabase database types and bind createServerClient to them.

Do not modify synced sources or root AGENTS.md. Before a module change, read overview, decisions, database, API, authentication, academic-domain and its relevant specialized contract. Complete planning/compatibility-checklist.md.
