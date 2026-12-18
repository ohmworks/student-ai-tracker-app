# Architecture decisions

All decisions below are accepted for this greenfield baseline. Any replacement requires a new ADR, backward-compatible migration and affected tests. Nothing in this table asserts deployment verification.

| ID | Context and options | Decision and rationale | Consequences / migration implications |
|---|---|---|---|
| ADR-001 | One backend vs separate API services | Next.js modular monolith; lowest operational burden | Web concurrency bounded by hosting; extract a service only after measured need, preserve /api/v1 |
| ADR-002 | Auth.js, custom auth, Supabase | Supabase Auth only, user JWT database client | Supabase dependency; export data and explicit identity migration needed to replace |
| ADR-003 | API filtering vs database isolation | RLS plus owner-composite foreign keys | More indexes/storage, but malicious parent IDs rejected even with valid ownership field |
| ADR-004 | Scheduled = held vs separate facts | Explicit occurrence lifecycle and independent attendance | Unknowns lower coverage; no false precision in projections; one shared domain implementation |
| ADR-005 | Raw UTC recurrence vs civil time | Local rule + IANA zone, materialized instants | DST policy required; editing profile timezone never shifts history |
| ADR-006 | Redis/managed queue vs PostgreSQL | PostgreSQL leases and fenced transactions for initial jobs | No extra queue bill; monitor contention, move behind same job contract if needed; do not run workers in request handlers |
| ADR-007 | Full future schema now vs phased migrations | Migrate core academic data and audit only | Jobs/uploads arrive before OCR; integrations/vector tables wait for beta; reserved names documented |
| ADR-008 | UI global store vs server-owned state | Server Components and local form state | No Redux or query cache initially; refresh after mutation, no authoritative browser persistence |
| ADR-009 | Destructive edits vs revisions | Archive academic resources and append protected revision rows | Audit contains private data; retain until account erasure, backups expire within policy |
| ADR-010 | Generated API spec vs duplicate handwritten schemas | Zod input schemas and derived TS; endpoint inventory is behavior contract | Export OpenAPI from these schemas when endpoints land; do not hand-maintain competing request types |
| ADR-011 | Known denominator vs assuming missing absent | Percentage = present / known, with held and coverage shown beside it | Label provisional until unknowns resolved; bounds show extremes, projections blocked on unknown history |
| ADR-012 | ORM vs SQL migrations + Supabase client | SQL migration is canonical, generate DB types after apply | No unverified handwritten generated DB types; generated types required before CRUD module completion |

Infrastructure cost boundaries: Vercel web invocations, Supabase DB/storage/backups and an eventual worker instance are the base costs. AI adds per-request cost, disabled by default. Initial per-student quota reservations must be atomic in PostgreSQL; a process-local counter is never a production limit. Storage has fixed byte/page limits, jobs have bounded retries. All external services have manual-entry fallbacks. Exact vendor pricing is deliberately not assumed.
