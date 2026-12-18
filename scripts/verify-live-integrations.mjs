// Reads local server settings; prints only setting names and safe test outcomes.
// --ai sends fictional material to the Claude API. --worker runs one authenticated tick.
// --worker --watch repeats once per minute while this local process is running.
import nextEnv from '@next/env';
import Anthropic from '@anthropic-ai/sdk';
import { createCanvas } from '@napi-rs/canvas';
nextEnv.loadEnvConfig(process.cwd());
// ANTHROPIC_MODEL is optional and defaults to claude-opus-5-5.
const required = ['APP_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'TRACKER_WORKER_SERVICE_KEY', 'TRACKER_CRON_SECRET', 'ANTHROPIC_API_KEY',
  'TRACKER_GOOGLE_CLIENT_ID', 'TRACKER_GOOGLE_CLIENT_SECRET', 'TRACKER_CLASSROOM_TOKEN_KEY'];
const missing = required.filter(name => !process.env[name]?.trim());
console.log('Missing settings:');
console.log(missing.length ? missing.join('\n') : 'None');
if (process.env.TRACKER_CLASSROOM_TOKEN_KEY && Buffer.from(process.env.TRACKER_CLASSROOM_TOKEN_KEY, 'base64').length !== 32) {
  console.log('Invalid setting: TRACKER_CLASSROOM_TOKEN_KEY');
  process.exitCode = 1;
}
const need = names => {
  if (names.some(name => !process.env[name]?.trim())) throw new Error('Required settings are missing.');
};
function pdf(text) {
  const stream = `BT /F1 20 Tf 50 700 Td (${text}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let result = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(result)); result += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const offset = Buffer.byteLength(result);
  result += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`;
  return Buffer.from(result).toString('base64');
}
const model = () => process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5';
const claude = () => new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 60000 });
const request = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', max_tokens: 4000, output_config: { effort: 'low' } };
function failure(error) {
  if (!(error instanceof Anthropic.APIError)) return error;
  const quota = error.status === 402 || error.type === 'billing_error' || /spend_limit/.test(error.errorCode ?? '');
  return new Error(quota ? 'AI credits exhausted or spend limit reached; check Claude API billing.'
    : `AI request failed (HTTP ${error.status ?? 'stream'}, ${error.type ?? 'unknown'}); check the key, model access or provider availability.`);
}
async function probe(source, expected) {
  let message;
  try {
    message = await claude().beta.messages.create({ ...request, model: model(),
      output_config: { ...request.output_config, format: { type: 'json_schema', schema: { type: 'object',
        properties: { marker: { type: 'string' } }, required: ['marker'], additionalProperties: false } } },
      messages: [{ role: 'user', content: [source,
        { type: 'text', text: 'Read the attached fictional course material. Return JSON with one field marker containing only the printed marker.' }] }] });
  } catch (error) { throw failure(error); }
  const output = message.content.filter(block => block.type === 'text').map(block => block.text).join('');
  let parsed;
  try { parsed = JSON.parse(output); } catch { throw new Error('AI did not return valid JSON.'); }
  if (message.stop_reason !== 'end_turn' || parsed.marker !== expected) throw new Error('AI did not correctly read the fictional material.');
}
try {
  if (process.argv.includes('--ai')) {
    need(['ANTHROPIC_API_KEY']);
    let text = '';
    let stop = null;
    try {
      const stream = await claude().beta.messages.create({ ...request, model: model(), stream: true,
        messages: [{ role: 'user', content: 'Explain last-in first-out order in one sentence.' }] });
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') text += event.delta.text;
        if (event.type === 'message_delta') stop = event.delta.stop_reason;
      }
    } catch (error) { throw failure(error); }
    if (stop !== 'end_turn' || !text) throw new Error('AI stream did not complete.');
    console.log(`PASS: real Claude text stream (${model()})`);
    const canvas = createCanvas(900, 160);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 900, 160); ctx.fillStyle = 'black'; ctx.font = '36px Arial';
    ctx.fillText('Marker: FICTIONAL-STACK-73', 20, 85);
    await probe({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: canvas.toBuffer('image/png').toString('base64') } }, 'FICTIONAL-STACK-73');
    console.log('PASS: real image understanding and JSON output');
    await probe({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf('Marker: FICTIONAL-QUEUE-82') } }, 'FICTIONAL-QUEUE-82');
    console.log('PASS: real PDF understanding and JSON output');
  }
  if (process.argv.includes('--worker')) {
    need(['APP_URL', 'TRACKER_WORKER_SERVICE_KEY', 'TRACKER_CRON_SECRET']);
    const watch = process.argv.includes('--watch');
    if (watch) console.log('Local worker schedule active every minute while this process is running.');
    do {
      const started = Date.now();
      const result = await fetch(new URL('/api/internal/study-worker', process.env.APP_URL), {
        method: 'POST', signal: AbortSignal.timeout(125000),
        headers: { Authorization: 'Bearer ' + process.env.TRACKER_CRON_SECRET },
      });
      if (!result.ok) throw new Error(`Worker failed (HTTP ${result.status}); check server settings and restart the app.`);
      const data = await result.json();
      if (!Number.isInteger(data.processed)) throw new Error('Unexpected worker response.');
      if (!watch || data.processed) console.log(`Worker tick: ${data.processed} job(s) attempted. Check document/sync state for success; an empty tick is not job verification.`);
      if (watch) await new Promise(resolve => setTimeout(resolve, Math.max(1000, 60000 - (Date.now() - started))));
    } while (watch);
  }
} catch (error) {
  // Only messages authored here are displayed. Network exceptions can contain URLs.
  const safe = /^(Required settings|AI |Worker |Unexpected worker)/.test(error.message);
  console.error(safe ? error.message : 'Verification failed; check network access and server availability.');
  process.exitCode = 1;
}
