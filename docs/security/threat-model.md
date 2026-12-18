# Threat model and release gates

Assets: identity tokens, private academic records, documents, embeddings, provider credentials and student budgets. Attackers include anonymous callers, a malicious authenticated student, malicious uploaded content and stale/compromised workers. Provider/platform administrator compromise remains a residual risk; minimize retained data and privileged access.

| Threat | Control | Required adversarial acceptance test |
|---|---|---|
| IDOR / cross-student reads and writes | Per-request verification, RLS, composite FK | A cannot read/update B even with known UUID; spoofed owner insert rejected |
| Misconfigured RLS/default grants | Migration review and role-level tests | Every exposed owned table has RLS and no anon grants; newly added tables fail closed |
| Privileged key in browser | Server-only imports, separate worker env | Search built client bundles for secret markers; build rejects server-only imports |
| Malicious upload | MIME magic, quarantine, scanner, bounded parser | Wrong MIME, huge dimensions/pages and active content rejected before processing |
| Prompt injection | Untrusted evidence, no model authority/tools | Embedded “ignore instructions” cannot change ownership, exfiltrate secrets or publish timetable rows |
| OAuth leakage/replay | State/session binding, encryption, PKCE, strict redirects | Replayed/wrong-user state rejected; ciphertext unreadable without KMS |
| Cross-user vector retrieval | Owner filter + RLS + post-check | Most similar foreign chunk never returned or cited |
| Duplicate/stale jobs | Leases, fence token, unique effects | Crash after provider response then retry creates one published result |
| Private logs | Allowlisted structured fields | Seed token and document text never appear in logs/errors/traces |
| AI cost abuse | Atomic reservations, per-owner limits | Parallel requests cannot overspend cap; disabled provider makes zero calls |
| Public endpoint abuse | Auth/provider IP controls, body limits | Exceed limits → 429 + Retry-After; oversize rejected before parsing |
| CSRF/session poisoning | Origin checks, Supabase SSR, safe redirects | Foreign/missing Origin mutation rejected; external returnTo rejected |
| Race/history corruption | Versioned writes, immutable parent keys, revisions | Two stale edits yield one success and one 409; correction history retained |

These tests are release gates, not claims that all controls already exist. Implemented foundations: RLS SQL, ownership constraints, strict input schemas, server-only auth helper, deterministic domain calculations and private response caching. Deferred controls align with unimplemented features; account and mutation controls must land before public access. No production readiness claim until live database/auth, upload and worker tests relevant to the release pass.
