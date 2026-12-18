# Required module completion checklist

- [ ] Read relevant architecture decisions and shared contracts before edits.
- [ ] Reuse Supabase Auth, per-request verification and cookie refresh; no second identity system.
- [ ] Respect canonical tables, immutability, ownership-composite FKs and historical revisions.
- [ ] Add versioned non-destructive migration; no edits to applied migrations.
- [ ] RLS/grants tested as anonymous, student A and student B for reads and writes.
- [ ] Privileged worker/resource ownership checked independently of payload owner.
- [ ] Runtime schemas, derived types, response envelopes and API versioning preserved.
- [ ] Retried writes and concurrency tested; idempotency/expected version semantics preserved.
- [ ] Semantic design tokens, keyboard access and responsive layouts used.
- [ ] Loading, empty, error/retry and permission states implemented; demo visibly separate.
- [ ] IANA zones, DST policy, civil dates and immutable historical instants preserved.
- [ ] Deterministic shared calculations used; no planned-as-held or unknown-as-absent inference.
- [ ] AI outputs schema-validated and user-confirmed; retrieval owner-scoped.
- [ ] Manual alternatives work with providers disabled.
- [ ] Existing relevant functionality regression-tested; tests accurately marked PASS/FAIL/NOT RUN.
- [ ] Logs/cache/client bundles contain no secrets or private academic data.
- [ ] Documents, ADRs, tests and contracts updated together; compatibility implications reported.
- [ ] Relevant deployment/security/restore gates passed before claiming production readiness.
