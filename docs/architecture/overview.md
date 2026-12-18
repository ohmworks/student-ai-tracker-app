# Architecture baseline · Block 1

Status: implementation foundation, not a completed or production-certified application. Assessment date: 2026-11-16. The repository contained only AGENTS.md and an empty sources directory. No framework, manifests, database, migrations, authentication, environment files or prior decisions existed. No existing production functionality was replaced. Synced sources remain untouched.

## Scope and minimum architecture

One private workspace per Supabase Auth student. No organization tenancy, roles, billing, faculty or administration portals. Next.js App Router and TypeScript provide web UI and server endpoints; Tailwind v4 and semantic CSS tokens define presentation. Supabase provides Auth, PostgreSQL with RLS and, when uploads arrive, private Storage. Domain calculations remain pure TypeScript. Zod schemas are the API input authority; PostgreSQL migrations are the persistence authority. No ORM or separate backend service.

Vercel hosts the web application. A separately deployed long-running Node worker will consume PostgreSQL jobs when OCR is implemented. It is not provisioned by this block. pgvector, Google Classroom, push, email and document retrieval are later work, not current dependencies. A PostgreSQL queue avoids a Redis service initially; transaction contention and database capacity must be monitored.

```mermaid
flowchart LR
 Student[Student browser] --> Web[Next.js on Vercel]
 Student --> Auth[Supabase Auth]
 Web --> Auth
 Web --> DB[(PostgreSQL with RLS)]
 Web -. signed upload authorization .-> Storage[Private Storage]
 Worker[Future durable worker] -. leased jobs .-> DB
 Worker -. bounded provider calls .-> AI[AI provider]
 Worker -. Phase 2 .-> Google[Google Classroom]
 Worker -. authorized object access .-> Storage
```

```mermaid
flowchart TD
 Routes[Routes and accessible UI] --> Schemas[Shared Zod contracts]
 Routes --> Auth[Session verification]
 Routes --> Services[Feature services]
 Services --> Domain[Pure academic calculations]
 Services --> Client[Student-scoped DB client]
 Client --> RLS[Database constraints and RLS]
 Workers[Future worker handlers] --> Domain
 Workers --> Adapters[Server-only adapters]
 Workers --> RPC[Restricted transactional job functions]
```

## Data flow and boundaries

1. Supabase creates a student session; cookie refresh runs in proxy. Each protected data operation independently verifies the user. Browser-supplied identity never determines ownership.
2. A route validates strict request schemas, verifies resource ownership through the user-scoped client, and calls domain services. RLS remains active under the student's JWT. Responses use private/no-store caching.
3. Writes use composite owner/parent foreign keys. History triggers preserve before/after values. Regular authenticated clients cannot hard-delete academic rows.
4. Attendance views read held occurrences and outcomes, then call one shared calculation service. Planned occurrences are predictions, never facts.
5. Future uploads reserve a student-owned metadata row, use short-lived signed upload access, and enqueue a payload-reference job. A worker validates the immutable owner and resource reference before reading bytes. AI results become drafts; student confirmation creates timetable records.

Browser keys are public capabilities gated by RLS, never database administrator credentials. Migration credentials exist only in CI/operator context. Worker secrets never enter the web environment. Private data is excluded from logs, shared caching, analytics payloads and provider prompts unless necessary for an explicitly requested task.

## Sources used for framework conventions

- [Next.js Proxy convention](https://nextjs.org/docs/app/getting-started/proxy)
- [Supabase cookie-based SSR clients](https://supabase.com/docs/guides/auth/server-side/creating-a-client)

The foundation uses getUser for server verification, accepting the extra Auth request to simplify revocation behavior. Dependency versions are resolved in package-lock.json and were audited during installation; use npm ci for repeatable builds. PGlite is a development-only PostgreSQL test runtime, not application persistence or production infrastructure.
