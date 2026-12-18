import 'server-only';
import webpush from 'web-push';
import { ProviderError } from './ai-provider';
import { classroomConfigured, pushPublicKey, studyService } from './block-b';
import { syncGoogle, type ClassroomPayload } from './classroom';
import { DocumentError } from './document-files';
import { extractDocument, type DocumentInput } from './document-worker';
import type { Json } from '../types/database.generated';

type Job = { id: string; owner_id: string; lease: string; kind: 'document'|'classroom'|'push'; document?: DocumentInput };
type PushPayload = { endpoint: string; public_key: string; auth_key: string; tag: string; quiet_until: string };
type StudyService = ReturnType<typeof studyService>;

async function push(db: StudyService, args: { job_id: string; token: string }) {
  const publicKey = pushPublicKey();
  if (!publicKey) throw new ProviderError('push_unavailable');
  const { data, error } = await db.rpc('block_b_push_payload', args);
  if (error) throw error;
  if (!data) return;
  const message = data as PushPayload;
  const defer = Math.floor((Date.parse(message.quiet_until) - Date.now()) / 1000);
  if (defer > 1) throw new ProviderError('quiet_hours', defer);
  try {
    await webpush.sendNotification({
      endpoint: message.endpoint, keys: { p256dh: message.public_key, auth: message.auth_key },
    }, JSON.stringify({ tag: message.tag }), {
      TTL: 900, timeout: 12000, topic: message.tag.replace(/-/g,''), vapidDetails: {
        publicKey, privateKey: process.env.TRACKER_VAPID_PRIVATE_KEY!, subject: process.env.TRACKER_VAPID_SUBJECT!,
      },
    });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) throw new ProviderError('expired_subscription');
    throw new ProviderError('push_unavailable', !status || status === 429 || status >= 500 ? 45 : null);
  }
}
async function classroom(db: StudyService, job: Job, args: { job_id: string; token: string }) {
  if (!classroomConfigured()) throw new ProviderError('google_unavailable');
  const { data, error } = await db.rpc('block_b_classroom_payload', args);
  if (error) throw error;
  if (!data) throw new ProviderError('google_unavailable');
  const payload = data as ClassroomPayload;
  return await syncGoogle(payload, job.owner_id, async credential => {
    const saved = await db.rpc('block_b_classroom_rotate', { ...args, credential, generation: payload.generation });
    if (saved.error || !saved.data) throw new ProviderError('google_unavailable', 45);
  }) as unknown as Json;
}
async function execute(db: StudyService, job: Job) {
  const args = { job_id: job.id, token: job.lease };
  let result: Json = null;
  let code: string | null = null;
  let retry_seconds: number | null = null;
  try {
    if (job.kind === 'document') result = await extractDocument(job.document!);
    if (job.kind === 'classroom') result = await classroom(db, job, args);
    if (job.kind === 'push') await push(db, args);
  } catch (error) {
    code = error instanceof ProviderError || error instanceof DocumentError ? error.code : 'provider_unavailable';
    retry_seconds = error instanceof ProviderError ? error.retrySeconds : error instanceof DocumentError ? null : 45;
  }
  const finish = await db.rpc(job.kind === 'document' ? 'block_b_finish_document' : 'block_b_finish_integration',
    { ...args, result, code, retry_seconds });
  if (finish.error) throw finish.error;
  return code;
}
async function runOne(db: StudyService) {
  const claim = await db.rpc('block_b_claim');
  if (claim.error) throw claim.error;
  if (!claim.data) return false;
  await execute(db, claim.data as unknown as Job);
  return true;
}
// Added in migration 202612180011; not yet part of the generated hosted types.
type ClaimClassroom = (name: 'block_b_claim_classroom', args: { student: string; force: boolean }) =>
  PromiseLike<{ data: unknown; error: { code?: string } | null }>;
/** Runs this student's due Classroom sync inside the request, so no separate scheduler is required.
 *  `force` also pulls a queued retry forward (manual "Sync now"); otherwise only stale or queued work runs. */
export async function syncClassroomNow(owner: string, force = false) {
  if (!classroomConfigured()) return { ran: false, code: null as string | null };
  const db = studyService();
  const claim = await (db.rpc.bind(db) as unknown as ClaimClassroom)('block_b_claim_classroom', { student: owner, force });
  if (claim.error) throw claim.error;
  if (!claim.data) return { ran: false, code: null as string | null };
  return { ran: true, code: await execute(db, claim.data as Job) };
}

export async function runStudyWorker() {
  const db = studyService();
  const maintenance = await db.rpc('block_b_tick', { schedule_push: !!pushPublicKey() });
  if (maintenance.error) throw maintenance.error;
  const prune = await db.rpc('block_b_prune');
  if (prune.error) throw prune.error;
  const attempts = await Promise.allSettled([runOne(db), runOne(db)]);
  if (attempts.some(attempt => attempt.status === 'rejected')) throw new Error('Worker database error');
  return attempts.filter(attempt => attempt.status === 'fulfilled' && attempt.value).length;
}
