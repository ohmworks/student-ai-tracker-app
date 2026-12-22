# Deployment and operations

## Environments and configuration

Development: Node 22.18+ (current checks use available Node 24), npm lockfile, dedicated local Supabase CLI/Docker or isolated hosted development project. Staging: separate Supabase project, bucket namespace, provider credentials, OAuth app and worker, synthetic users only. Production: Vercel project with strict env scoping, Supabase managed PostgreSQL/Auth/Storage and eventual long-running worker hosted near DB. Preview deployments never inherit production service keys or data. Choose worker vendor when OCR ships; Docker-capable Node runtime with graceful shutdown is sufficient, no Kubernetes requirement.

.env.example lists every variable the app reads, grouped by feature. NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are browser-safe, and TRACKER_VAPID_PUBLIC_KEY is sent to browsers that enable push. All others are server-only. TRACKER_WORKER_SERVICE_KEY is used by the study worker, uploads, tutor and Classroom. SUPABASE_ACCOUNT_ADMIN_KEY is a separate server-only variable used for verified account erasure. APP_URL is the exact deployment origin. With no AI key and AI_PROVIDER blank, no AI request is made. No real keys or student data in examples, commits, build arguments or error messages. Vercel secret store and worker secret store are separate; KMS access restricted by environment. Rotate credentials on exposure and test revocation.

## Release sequence

1. Install with npm ci from reviewed package-lock.json; run unit tests, tsc, build and dependency audit. Initial install used ignore-scripts; validate approved native dependency requirements on the target platform.
2. Provision dedicated Supabase environment; configure Auth site URL, exact redirect allowlist, verified email, SMTP and abuse controls. Apply foundation and account migrations in sequence with operator credentials, never automatically from web startup.
3. Run SQL isolation suite and real two-user auth/API tests. Generate DB TS types from the resulting schema and commit them with CRUD work. Inspect all grants/policies. No public app exposure before account/mutation security gates pass.
4. Apply expand-only migrations to staging; test backup restore and rollback application version. Deploy Vercel preview/staging build with environment values; smoke-test public, unauthenticated and authenticated pages and private no-store responses.
5. Deploy immutable production build after staging gates. Observe safe errors/latency; enable each external feature by explicit capability flag only after its worker/policies/quotas are ready.
6. Before OCR, provision worker with narrow DB role and service-specific secrets; SIGTERM stops claims, allows bounded finish or lease expiry. Verify reaper and failed-job views before enabling uploads.

Rollback: redeploy previous compatible Vercel/worker image, disable new feature, stop new job claims if necessary. Never down-migrate by deleting academic columns/rows. Fix forward; destructive migrations require tested backups and explicit data-retention review. Expand/contract leaves old application compatible through rollback window.

## Observability and recovery

Structured events: timestamp, environment, release, request_id, job_id when applicable, route template, safe error code, duration_ms and retry count. No email, names, academic contents, document text, raw URL queries, JWTs, OAuth tokens or signed URLs. Pseudonymous owner correlation only through restricted keyed hash when necessary. Monitoring groups by safe codes; capture minimal context with scrubbers. Alert on auth failure spikes, RLS errors, 5xx, queue age/lease recovery, provider quota, object cleanup failures and failed backups. Retain operational logs 14 days, job diagnostics 30 days, restricted audit access.

Choose a managed backup/PITR tier meeting RPO <=24h and RTO <=8h initially; these are objectives, not vendor guarantees. Quarterly isolated restore drill verifies row counts, RLS, Auth relationships, storage bytes and credentials/key availability. Confirm actual retention <=35 days to honor deletion policy. Object Storage backup must be configured separately; a DB backup alone cannot recover files. Record drill duration and failures. Restore before replaying jobs; invalidate stale leases and verify side-effect dedupe.

Dependency updates weekly via lockfile review, with urgent security patches prioritized. CI runs tests/build/audit; review transitive package changes and install scripts. Costs/limits: track DB size and connections, worker CPU/timeouts, storage bytes and AI reserved/spent budget. Set pool limits before load testing. Operational launch is blocked until credentials, projects, worker (when needed), restore drill and relevant security tests exist.
