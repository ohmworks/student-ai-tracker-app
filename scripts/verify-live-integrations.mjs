// Reads local server settings; prints only setting names and safe test outcomes.
// --ai sends fictional material to the configured AI provider (Gemini, Groq, OpenRouter, Ollama or Claude). --worker runs one authenticated tick.
// --worker --watch repeats once per minute while this local process is running.
import nextEnv from '@next/env';
import Anthropic from '@anthropic-ai/sdk';
import { createCanvas } from '@napi-rs/canvas';
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';
nextEnv.loadEnvConfig(process.cwd());
// Mirrors src/server/ai-settings.ts: AI_PROVIDER, AI_API_KEY, AI_MODEL and AI_BASE_URL are optional overrides.
const env = name => process.env[name]?.trim() || '';
const presets = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', key: 'GEMINI_API_KEY', schema: true },
  groq: { url: 'https://api.groq.com/openai/v1', model: 'qwen/qwen3.8-27b', key: 'GROQ_API_KEY', schema: false, extra: { reasoning_format: 'hidden' } },
  openrouter: { url: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-31b-it:free', key: 'OPENROUTER_API_KEY', schema: false },
  ollama: { url: 'http://localhost:11434/v1', model: 'qwen3.8', key: null, schema: true },
  anthropic: { url: '', model: 'claude-opus-5-5', key: 'ANTHROPIC_API_KEY', schema: true },
};
const provider = env('AI_PROVIDER').toLowerCase() || (env('GEMINI_API_KEY') || env('AI_API_KEY') ? 'gemini'
  : env('GROQ_API_KEY') ? 'groq' : env('OPENROUTER_API_KEY') ? 'openrouter' : env('ANTHROPIC_API_KEY') ? 'anthropic' : '');
const preset = presets[provider];
const aiKey = preset ? env('AI_API_KEY') || (preset.key ? env(preset.key) : '') : '';
const aiReady = !!preset && (!preset.key || !!aiKey);
const required = ['APP_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'TRACKER_WORKER_SERVICE_KEY', 'TRACKER_CRON_SECRET',
  'TRACKER_GOOGLE_CLIENT_ID', 'TRACKER_GOOGLE_CLIENT_SECRET', 'TRACKER_CLASSROOM_TOKEN_KEY'];
const missing = required.filter(name => !process.env[name]?.trim());
console.log('Missing settings:');
if (!aiReady) missing.push(preset ? (preset.key ? `AI_API_KEY or ${preset.key}` : 'AI_PROVIDER') : 'GEMINI_API_KEY (or AI_PROVIDER with its key)');
console.log(missing.length ? missing.join('\n') : 'None');
if (env('AI_PROVIDER') && !preset) console.log('Invalid setting: AI_PROVIDER');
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
const model = () => env('AI_MODEL') || (provider === 'anthropic' ? env('ANTHROPIC_MODEL') : '') || preset.model;
const claude = () => new Anthropic({ apiKey: aiKey, maxRetries: 0, timeout: 60000 });
// Same renderer the app uses for PDFs sent to OpenAI-compatible providers.
const renderPage = base64 => new Promise((done, fail) => {
  const worker = new Worker(join(process.cwd(), 'scripts', 'pdf-parser.cjs'), { workerData: { bytes: new Uint8Array(Buffer.from(base64, 'base64')), preview: 1, limit: 15 } });
  worker.once('message', result => result.png ? done(Buffer.from(result.png).toString('base64')) : fail(new Error('AI probe PDF could not be rendered.')));
  worker.once('error', () => fail(new Error('AI probe PDF could not be rendered.')));
});
async function compat(body) {
  let response;
  try {
    response = await fetch((env('AI_BASE_URL') || preset.url).replace(/\/+$/, '') + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', ...(aiKey ? { Authorization: 'Bearer ' + aiKey } : {}) },
      body: JSON.stringify({ model: model(), max_tokens: 4000, ...preset.extra, ...body }) });
  } catch { throw new Error(`AI request failed (no connection to ${provider}); check the base URL or that the local server is running.`); }
  if (!response.ok) {
    const quota = response.status === 402 || /insufficient_quota/.test(await response.clone().text().catch(() => ''));
    throw new Error(quota ? 'AI credits exhausted or spend limit reached; check provider billing.'
      : response.status === 429 ? 'AI free-tier rate limit or daily quota reached; wait and retry.'
      : `AI request failed (HTTP ${response.status}); check the key, model access or provider availability.`);
  }
  return response;
}
const request = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', max_tokens: 4000, output_config: { effort: 'low' } };
function failure(error) {
  if (!(error instanceof Anthropic.APIError)) return error;
  const quota = error.status === 402 || error.type === 'billing_error' || /spend_limit/.test(error.errorCode ?? '');
  return new Error(quota ? 'AI credits exhausted or spend limit reached; check Claude API billing.'
    : `AI request failed (HTTP ${error.status ?? 'stream'}, ${error.type ?? 'unknown'}); check the key, model access or provider availability.`);
}
async function probe(source, expected) {
  if (provider !== 'anthropic') {
    const prompt = 'Read the attached fictional course material. Return JSON with one field marker containing only the printed marker.';
    const schema = { type: 'object', properties: { marker: { type: 'string' } }, required: ['marker'] };
    const image = source.type === 'document' ? await renderPage(source.source.data) : source.source.data;
    const data = await (await compat({ response_format: preset.schema ? { type: 'json_schema', json_schema: { name: 'probe', schema } } : { type: 'json_object' },
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + image } }, { type: 'text', text: prompt }] }] })).json();
    let parsed;
    try { parsed = JSON.parse(data.choices[0].message.content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '').replace(/^```(?:json)?\s*|\s*```\s*$/g, '')); }
    catch { throw new Error('AI did not return valid JSON.'); }
    if (parsed.marker !== expected) throw new Error('AI did not correctly read the fictional material.');
    return;
  }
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
    if (!aiReady) throw new Error('Required settings are missing.');
    let text = '';
    let stop = null;
    if (provider !== 'anthropic') {
      const response = await compat({ stream: true, messages: [{ role: 'user', content: 'Explain last-in first-out order in one sentence.' }] });
      for (const line of (await response.text()).split(/\r?\n/)) {
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
        const choice = JSON.parse(line.slice(5)).choices?.[0];
        text += choice?.delta?.content ?? '';
        if (choice?.finish_reason) stop = choice.finish_reason === 'stop' ? 'end_turn' : choice.finish_reason;
      }
    } else try {
      const stream = await claude().beta.messages.create({ ...request, model: model(), stream: true,
        messages: [{ role: 'user', content: 'Explain last-in first-out order in one sentence.' }] });
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') text += event.delta.text;
        if (event.type === 'message_delta') stop = event.delta.stop_reason;
      }
    } catch (error) { throw failure(error); }
    if (stop !== 'end_turn' || !text) throw new Error('AI stream did not complete.');
    console.log(`PASS: real ${provider} text stream (${model()})`);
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
