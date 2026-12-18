import { timingSafeEqual } from 'node:crypto';
import { runStudyWorker } from '../../../../server/study-worker';
import { workerConfigured } from '../../../../server/block-b';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request) {
  const auth = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + process.env.TRACKER_CRON_SECRET);
  if (!workerConfigured() || auth.length !== expected.length || !timingSafeEqual(auth,expected)) {
    return new Response(null, { status: 404 });
  }
  try { return Response.json({ processed: await runStudyWorker() }, { headers: { 'Cache-Control': 'no-store' } }); }
  catch { return Response.json({ error: 'Processing is temporarily unavailable.' }, { status: 503 }); }
}
