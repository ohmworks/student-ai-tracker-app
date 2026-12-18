import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';

// Execute the real server modules in an isolated test process. Only the
// framework server-only marker is replaced; network responses are local stubs.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export{}', shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.includes('/src/')) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.ts') && url.includes('/src/')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText,
    };
    return next(url, context);
  },
});
process.env.ANTHROPIC_API_KEY = 'test-only';
const { startAnswer, answerEvents, structuredExtraction } = await import('../src/server/ai-provider.ts');

const apiError = (status, type, extra = {}, headers = {}) => Response.json({ type: 'error',
  error: { type, message: 'DO NOT EXPOSE', ...extra }, request_id: 'req_fixture' }, { status, headers });
const message = text => Response.json({ id: 'msg_fixture', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
const sse = events => events.map(data => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`).join('');
const answer = (text, stop = 'end_turn', end = true) => [
  { type: 'message_start', message: { id: 'msg_fixture', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } },
  ...(end ? [{ type: 'message_stop' }] : []),
];
const collect = async events => { const out = []; for await (const delta of answerEvents(events)) out.push(delta); return out; };
const question = [{ type: 'text', text: 'Fictional question' }];
const { extractDocument } = await import('../src/server/document-worker.ts');
const { googleConsent, encryptRefresh, syncGoogle } = await import('../src/server/classroom.ts');

function pdf(text) {
  const stream = `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`;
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

test('real provider adapter keeps quota failures non-retryable and bounds transient retries', async t => {
  const original = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = 'test-only';
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return apiError(402, 'billing_error'); };
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_quota' && error.retrySeconds === null && !error.message.includes('EXPOSE'));
  globalThis.fetch = async () => { calls++; return apiError(429, 'rate_limit_error', {}, { 'retry-after': '99999' }); };
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_rate_limit' && error.retrySeconds === 3600);
  assert.equal(calls, 2, 'the SDK must not retry; the job queue owns retries');
  globalThis.fetch = async () => apiError(429, 'rate_limit_error', { details: { error_code: 'enforced_spend_limit_reached' } });
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_quota' && error.retrySeconds === null);
  globalThis.fetch = async () => apiError(529, 'overloaded_error');
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_rate_limit' && error.retrySeconds === 30);
  globalThis.fetch = async () => apiError(401, 'authentication_error');
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_credentials' && error.retrySeconds === null);
  globalThis.fetch = async () => apiError(402, 'billing_error');
  await assert.rejects(structuredExtraction(null, 'Fictional notes', 'Return JSON', z.object({ ok: z.boolean() })),
    error => error.code === 'provider_quota' && error.retrySeconds === null);
});

test('stream requires completion and handles split event boundaries', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const bytes = new TextEncoder();
  const input = sse(answer('Hello'));
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) {
    c.enqueue(bytes.encode(input.slice(0, 27))); c.enqueue(bytes.encode(input.slice(27, 300))); c.enqueue(bytes.encode(input.slice(300))); c.close();
  } }), { headers: { 'Content-Type': 'text/event-stream' } });
  assert.deepEqual(await collect(await startAnswer('Fictional tutor', question)), ['Hello']);
  await assert.rejects(collect(answer('Partial', 'end_turn', false)), error => error.code === 'provider_unavailable');
  await assert.rejects(collect(answer('Partial', 'max_tokens')), error => error.code === 'provider_unavailable');
  await assert.rejects(collect(answer('', 'refusal')), error => error.code === 'provider_unavailable');
  globalThis.fetch = async () => new Response(sse([answer('x')[0], { type: 'error', error: { type: 'billing_error', message: 'DO NOT EXPOSE' } }]),
    { headers: { 'Content-Type': 'text/event-stream' } });
  await assert.rejects(collect(await startAnswer('Fictional tutor', question)), error => error.code === 'provider_quota' && !error.message.includes('EXPOSE'));
});

test('tutor request uses the current Claude model, refusal fallback and image blocks', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  delete process.env.ANTHROPIC_MODEL;
  let mismatch;
  // The SDK reports a throwing transport as a connection error; keep the assertion itself.
  globalThis.fetch = async (url, init) => { try { return await check(url, init); } catch (error) { mismatch = error; throw error; } };
  t.after(() => { if (mismatch) throw mismatch; });
  const check = async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(new URL(url).pathname, '/v1/messages');
    const headers = new Headers(init.headers);
    assert.ok(headers.get('x-api-key') === 'test-only' || headers.get('authorization') === 'Bearer test-only');
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.fallbacks, 'default');
    assert.match(new Headers(init.headers).get('anthropic-beta'), /server-side-fallback-2026-07-01/);
    assert.equal(body.stream, true);
    assert.equal(body.temperature, undefined);
    assert.equal(body.messages[0].content[0].type, 'image');
    assert.equal(body.messages[0].content[0].source.media_type, 'image/png');
    return new Response(sse(answer('Fine')), { headers: { 'Content-Type': 'text/event-stream' } });
  };
  const { filePart } = await import('../src/server/ai-provider.ts');
  assert.deepEqual(await collect(await startAnswer('Fictional tutor', [filePart({ mime: 'image/png', base64: 'dGVzdA==' }), ...question])), ['Fine']);
});

test('image OCR passes original to provider and validates uncertain extracted fields', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const row = { subject: 'Fictional Algorithms', weekday: 1, local_start: '09:00', local_end: null,
    lecture_type: 'theory', batch: null, room: null, issues: ['Confirm the end time.'] };
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.match(body.system, /untrusted data/);
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.ok(body.output_config.format.schema.properties.rows);
    assert.ok(body.messages[0].content.some(part => part.type === 'image'));
    assert.match(body.messages[0].content.at(-1).text, /json/i);
    return message(JSON.stringify({ rows: [row], warning: null }));
  };
  const result = await extractDocument({ mime: 'image/png', kind: 'timetable', pages: 1, base64: 'test' });
  assert.equal(result.rows[0].local_end, null);
  assert.match(result.rows[0].issues[0], /end time/);
  row.weekday = 9;
  await assert.rejects(extractDocument({ mime: 'image/png', kind: 'timetable', pages: 1, base64: 'test' }), error => error.code === 'provider_unavailable');
});

test('readable PDFs stay local while unparseable timetable layouts include the original', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => { throw new Error('Readable PDF must stay local'); };
  const note = await extractDocument({ mime: 'application/pdf', kind: 'notes', pages: 1,
    base64: pdf('A fictional stack removes the last item added.') });
  assert.match(note.pages[0].text, /last item/);
  const timetable = await extractDocument({ mime: 'application/pdf', kind: 'timetable', pages: 1,
    base64: pdf('Monday 09:00-10:00 Algorithms | Lecture | Batch B1') });
  assert.equal(timetable.rows[0].weekday, 1);
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    assert.ok(body.messages[0].content.some(part => part.type === 'document' && part.source.type === 'base64' &&
      part.source.media_type === 'application/pdf' && part.source.data.length > 0));
    return message(JSON.stringify({ rows: [{
      subject: 'Algorithms', weekday: 1, local_start: '09:00', local_end: '10:00', lecture_type: 'theory',
      batch: null, room: null, issues: ['Confirm batch.'],
    }], warning: 'Check the original layout.' }));
  };
  await extractDocument({ mime: 'application/pdf', kind: 'timetable', pages: 1,
    base64: pdf('Fictional grid with time columns and subject cells') });
  assert.equal(calls, 1);
});

test('Classroom adapter uses exact separate callback, read-only scopes and UTC coursework', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  process.env.APP_URL = 'http://localhost:3000';
  process.env.TRACKER_GOOGLE_CLIENT_ID = 'test-only';
  process.env.TRACKER_CLASSROOM_TOKEN_KEY = Buffer.alloc(32, 1).toString('base64');
  const consent = new URL(googleConsent().url);
  assert.equal(consent.searchParams.get('redirect_uri'), 'http://localhost:3000/api/v1/classroom/callback');
  assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
  assert.deepEqual(consent.searchParams.get('scope').split(' '), ['openid',
    'https://www.googleapis.com/auth/classroom.courses.readonly', 'https://www.googleapis.com/auth/classroom.coursework.me.readonly']);
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path === '/token') return Response.json({ access_token: 'fixture-access' });
    if (path === '/v1/courses') return Response.json({ courses: [{ id: '123', name: 'Fictional course' }] });
    if (path.endsWith('/studentSubmissions')) return Response.json({ studentSubmissions: [{ courseWorkId: 'work1', state: 'TURNED_IN' }] });
    assert.equal(path, '/v1/courses/123/courseWork');
    return Response.json({ courseWork: [{ id: 'work1', title: 'Fictional task', alternateLink: 'https://classroom.google.com/test',
      dueDate: { year: 2026, month: 12, day: 1 }, dueTime: { hours: 12 } }] });
  };
  const result = await syncGoogle({ credential: encryptRefresh('fixture-refresh', 'owner'), generation: 'fixture', mappings: [{ external_course: '123' }] }, 'owner', async () => {});
  assert.equal(result.work[0].due, '2026-12-01T12:00:00.000Z');
  assert.equal(result.work[0].submission, 'TURNED_IN');
  assert.equal(result.work[0].link, 'https://classroom.google.com/test');
  await assert.rejects(syncGoogle({ credential: encryptRefresh('fixture-refresh', 'owner'), generation: 'fixture', mappings: [] }, 'other-owner', async () => {}), error => error.code === 'reconnect');
});
