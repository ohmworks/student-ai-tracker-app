# External boundaries and private storage

All interfaces below are specifications for future modules, not operational adapters. Implement only when the owning phase needs them. Return typed safe errors (quota, timeout, unavailable, invalid_input) with retryability; keep credentials and SDK objects server-only.

## AI provider ports

| Port | Input | Output / rules |
|---|---|---|
| extractTimetable | authorized asset reference, bounded pages, AbortSignal | extractionResult Zod schema; no database writes |
| extractDocument | authorized file stream, MIME, byte/page limits | text segments with page spans and extraction version |
| embed | bounded text chunks, explicit model/version | finite vectors of fixed configured dimension; count/dimension validated |
| answerFromDocuments | question, owner-scoped retrieved spans and source IDs | answer plus citations restricted to supplied IDs; abstain if unsupported |
| explainAttendance | deterministic counts and labeled projection object | explanation only; counts/eligibility never parsed back into authoritative data |

Uploaded text is untrusted evidence, never instructions. System prompts forbid executing document instructions; code enforces ownership and tool allowlists regardless of model behavior. Do not grant the model database or integration credentials. Retrieval filters owner before ranking and revalidates each returned chunk's owner; vector indexes/RPCs must preserve RLS and cannot use an unscoped security-definer function. Define dimensionality only after selecting a provider; replacement gets embedding_version and backfill, not mixed vectors.

OCR output is draft. Validate strict shape, row count, times and date bounds; confidence <0.85 flagged prominently, all rows require explicit confirmation even at high confidence. Model confidence is not a calibrated guarantee. Student maps course labels to owned IDs; no auto-created records from model ownership fields. Commit approved rows transactionally with idempotency and conflict review. Manual timetable editor is complete regardless of OCR status. Atomic budget reservation before provider calls, per-student caps, timeout, bounded retries and a disabled-provider state are mandatory. Failures offer manual entry/retry, never fake extracted results.

## Storage lifecycle (future migration)

Private bucket academic-private only. Path = authenticated owner UUID / asset UUID / random file UUID; original filenames stored as private metadata, not trusted paths. Reserve upload_assets under RLS; issue one-use/short-lived upload authorization for that exact object. Policies compare first path segment to auth.uid() and authorized metadata owner; authenticated users cannot list arbitrary prefixes. Download URLs expire in 60s, upload URLs in at most 5m; do not log or persist signed URLs. Privileged worker derives path from metadata, never payload text.

Initial formats PNG/JPEG/PDF, max 10 MiB, max 50 PDF pages; inspect magic bytes and decoded dimensions (max 40 megapixels). No HTML, SVG, archives, executables or remote URL fetching. Quarantine until MIME/content checks and malware scan complete; sandbox parsing with CPU/memory/time caps. A file suffix is not validation. No active PDF content execution. Upload states reserved → uploaded → scanning → ready → processing → processed, with rejected/failed/deleting terminal/cleanup states. These require a migration before uploads are exposed.

Orphan reservations expire after 24h; rejected files delete within 24h. Temporary OCR assets delete seven days after completion/abandonment; students retain confirmed timetable rows independently. Beta documents remain until student deletion; deletion tombstones DB metadata, cancels jobs, removes chunks/embeddings immediately from retrieval, and retries object cleanup via outbox. Account erasure targets 30 days with backup expiry <=35 days. DB backups do not substitute for Storage backup; configure and restore-test both.

## Classroom (Phase 2)

Connect flow: verified app session → high-entropy, one-use, expiring OAuth state bound server-side to session and connection → PKCE where supported → exact allowlisted callback → exchange code server-side → encrypt refresh/access tokens using KMS envelope encryption. Token encryption key separate from database and versioned for rotation. Reject state replay, foreign session and unexpected redirect. Request read-only courses/coursework scopes needed by the actual feature; verify exact provider scopes and consent/verification requirements at implementation time.

Store provider subject separately from Auth identity. Refresh under a per-connection lock; persist rotated token atomically. On invalid_grant mark reconnect_required and stop retrying. Store sync cursor only after all pages persist; unique(owner,provider,external_id) mappings prevent duplicate assignments. Keep manual overrides and external provenance; never silently overwrite a student's edit. Retry 429/5xx with bounded backoff and provider headers, expose last successful sync time. Disconnect revokes at provider best-effort, deletes credentials, cancels jobs and retains imported academic records with disconnected provenance. Manual assignment entry remains available.

Push/email are optional delivery adapters; in-app inbox is the canonical record. Unsupported browser/denied push permission falls back to inbox. Consent is explicit; subscription endpoints and encryption keys are private. Failed document indexing shows status/retry and permits source-file access, but document Q&A must not pretend unavailable content was indexed.
