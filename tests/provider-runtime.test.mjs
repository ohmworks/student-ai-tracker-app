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
for (const name of ['AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL', 'AI_BASE_URL', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[name];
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
const { googleConsent, encryptRefresh, syncGoogle, exchangeGoogle, googleDeadline } = await import('../src/server/classroom.ts');
const { matchClassroomCourse } = await import('../src/contracts/study.ts');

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
  await assert.rejects(collect({ events: answer('Partial', 'end_turn', false) }), error => error.code === 'provider_unavailable');
  await assert.rejects(collect({ events: answer('Partial', 'max_tokens') }), error => error.code === 'provider_unavailable');
  await assert.rejects(collect({ events: answer('', 'refusal') }), error => error.code === 'provider_unavailable');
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

// OpenAI-compatible providers (Gemini by default) share one fetch transport.
const providerNames = ['AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL', 'AI_BASE_URL', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'ANTHROPIC_API_KEY'];
const providerBaseline = Object.fromEntries(providerNames.map(name => [name, process.env[name]]));
const originalFetch = globalThis.fetch;
function useProvider(t, values) {
  for (const name of providerNames) delete process.env[name];
  Object.assign(process.env, values);
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const name of providerNames) if (providerBaseline[name] === undefined) delete process.env[name]; else process.env[name] = providerBaseline[name];
  });
}
const chunks = (text, finish = 'stop') => [
  ...text.map(content => ({ choices: [{ index: 0, delta: { content } }] })),
  ...(finish ? [{ choices: [{ index: 0, delta: {}, finish_reason: finish }] }] : []),
];
const compatSse = events => events.map(data => `data: ${JSON.stringify(data)}\n\n`).join('') + 'data: [DONE]\n\n';
const completion = (content, finish = 'stop') => Response.json({ choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content } }] });

test('Gemini is the default free provider and streams OpenAI-compatible answers', async t => {
  useProvider(t, { GEMINI_API_KEY: 'test-only', ANTHROPIC_API_KEY: 'unused' });
  const { aiSettings } = await import('../src/server/ai-settings.ts');
  assert.equal(aiSettings().provider, 'gemini');
  assert.equal(aiSettings().model, 'gemini-3.8-flash');
  const { filePart } = await import('../src/server/ai-provider.ts');
  const input = compatSse(chunks(['<think>plan', '</think>Hel', 'lo']));
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-only');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'gemini-3.8-flash');
    assert.equal(body.stream, true);
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[0].content, /Fictional tutor/);
    assert.equal(body.messages[1].content[0].type, 'image_url');
    assert.equal(body.messages[1].content[0].image_url.url, 'data:image/png;base64,dGVzdA==');
    const bytes = new TextEncoder().encode(input);
    return new Response(new ReadableStream({ start(c) {
      c.enqueue(bytes.slice(0, 17)); c.enqueue(bytes.slice(17, 90)); c.enqueue(bytes.slice(90)); c.close();
    } }), { headers: { 'Content-Type': 'text/event-stream' } });
  };
  const answer = await startAnswer('Fictional tutor', [filePart({ mime: 'image/png', base64: 'dGVz\ndA==' }), ...question]);
  assert.equal((await collect(answer)).join(''), 'Hello');
  globalThis.fetch = async () => new Response(compatSse(chunks(['Partial'], 'length')), { headers: { 'Content-Type': 'text/event-stream' } });
  await assert.rejects(collect(await startAnswer('Fictional tutor', question)), error => error.code === 'provider_unavailable');
  globalThis.fetch = async () => new Response(compatSse(chunks(['Partial'], null)).replace('data: [DONE]\n\n', ''), { headers: { 'Content-Type': 'text/event-stream' } });
  await assert.rejects(collect(await startAnswer('Fictional tutor', question)), error => error.code === 'provider_unavailable');
  globalThis.fetch = async () => new Response(`data: ${JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'DO NOT EXPOSE' } })}\n\n`,
    { headers: { 'Content-Type': 'text/event-stream' } });
  await assert.rejects(collect(await startAnswer('Fictional tutor', question)), error => error.code === 'provider_rate_limit' && !error.message.includes('EXPOSE'));
});

test('OpenAI-compatible failures map to safe codes with bounded Retry-After', async t => {
  useProvider(t, { GEMINI_API_KEY: 'test-only' });
  const fail = (status, error, headers = {}) => async () => Response.json(error, { status, headers });
  globalThis.fetch = fail(429, [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'DO NOT EXPOSE' } }], { 'retry-after': '99999' });
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_rate_limit' && error.retrySeconds === 3600 && !error.message.includes('EXPOSE'));
  globalThis.fetch = fail(400, [{ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } }]);
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_credentials' && error.retrySeconds === null);
  globalThis.fetch = fail(429, { error: { type: 'insufficient_quota', code: 'insufficient_quota', message: 'DO NOT EXPOSE' } });
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_quota' && error.retrySeconds === null);
  globalThis.fetch = fail(402, { error: { code: 402, message: 'DO NOT EXPOSE' } });
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_quota');
  globalThis.fetch = fail(503, { error: { message: 'DO NOT EXPOSE' } });
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_unavailable' && error.retrySeconds === 30);
  globalThis.fetch = async () => { throw new Error('ECONNREFUSED'); };
  await assert.rejects(startAnswer('Fictional tutor', question), error => error.code === 'provider_unavailable' && error.retrySeconds === 30);
});

test('Gemini structured extraction uses JSON schema and renders scanned PDF pages as images', async t => {
  useProvider(t, { AI_PROVIDER: 'gemini', AI_API_KEY: 'test-only' });
  const row = { subject: 'Algorithms', weekday: 1, local_start: '09:00', local_end: '10:00', lecture_type: 'theory',
    batch: null, room: null, issues: [] };
  const formats = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    formats.push(body.response_format.type);
    assert.match(body.messages[0].content, /untrusted data/);
    const parts = body.messages[1].content;
    assert.ok(parts.some(part => part.type === 'text' && part.text === 'PDF page 1'));
    assert.ok(parts.some(part => part.type === 'image_url' && part.image_url.url.startsWith('data:image/png;base64,iVBOR')));
    assert.ok(!parts.some(part => JSON.stringify(part).includes('application/pdf')));
    if (body.response_format.type === 'json_schema') {
      assert.ok(body.response_format.json_schema.schema.properties.rows);
      assert.equal(body.response_format.json_schema.schema.$schema, undefined);
      if (formats.length === 1) return Response.json([{ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'schema' } }], { status: 400 });
    }
    return completion('```json\n' + JSON.stringify({ rows: [row], warning: null }) + '\n```');
  };
  const result = await extractDocument({ mime: 'application/pdf', kind: 'timetable', pages: 1,
    base64: pdf('Fictional grid with time columns and subject cells') });
  assert.equal(result.rows[0].subject, 'Algorithms');
  assert.deepEqual(formats, ['json_schema', 'json_object'], 'a rejected schema falls back to JSON mode once');
  globalThis.fetch = async () => completion(JSON.stringify({ rows: [row], warning: null }), 'length');
  await assert.rejects(extractDocument({ mime: 'image/png', kind: 'timetable', pages: 1, base64: 'test' }), error => error.code === 'provider_unavailable');
});

test('Groq uses JSON object mode with the schema in the prompt; Ollama needs no key', async t => {
  useProvider(t, { GROQ_API_KEY: 'test-only' });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://api.groq.com/openai/v1/chat/completions');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'qwen/qwen3.8-27b');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.match(body.messages[0].content, /JSON schema: .*"ok"/);
    return completion('<think>check</think>{"ok":true}');
  };
  assert.deepEqual(await structuredExtraction(null, 'Fictional notes', 'Return JSON', z.object({ ok: z.boolean() })), { ok: true });
  useProvider(t, { AI_PROVIDER: 'ollama', AI_MODEL: 'fictional-vision', AI_BASE_URL: 'http://127.0.0.1:11434/v1/' });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(new Headers(init.headers).get('authorization'), null);
    assert.equal(JSON.parse(init.body).model, 'fictional-vision');
    return new Response(compatSse(chunks(['Local'])), { headers: { 'Content-Type': 'text/event-stream' } });
  };
  assert.deepEqual(await collect(await startAnswer('Fictional tutor', question)), ['Local']);
  useProvider(t, { AI_PROVIDER: 'groq' });
  const { aiSettings } = await import('../src/server/ai-settings.ts');
  assert.equal(aiSettings(), null, 'a hosted provider without a key is not configured');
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

test('Classroom sync reports complete courses, catalog details, safe error codes and partial consent', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  process.env.APP_URL = 'http://localhost:3000';
  process.env.TRACKER_CLASSROOM_TOKEN_KEY = Buffer.alloc(32, 1).toString('base64');
  const credential = encryptRefresh('fixture-refresh', 'owner');
  const scopes = 'openid https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.coursework.me.readonly';
  let rotated = null;
  globalThis.fetch = async url => {
    const target = new URL(url);
    if (target.pathname === '/token') return Response.json({ access_token: 'fixture-access', refresh_token: 'rotated-refresh' });
    if (target.pathname === '/v1/courses') {
      assert.match(target.searchParams.get('fields'), /section,alternateLink/);
      return Response.json({ courses: [{ id: '123', name: 'Data Structures', section: ' B ', alternateLink: 'https://classroom.google.com/c/123' },
        { id: '456', name: 'Unmapped', alternateLink: 'https://evil.example/c' }] });
    }
    if (target.pathname.endsWith('/studentSubmissions')) return Response.json({ error: { status: 'PERMISSION_DENIED' } }, { status: 403 });
    return Response.json({ courseWork: [{ id: 'w1', title: 'Date only', dueDate: { year: 2026, month: 2, day: 3 } },
      { id: 'w2', title: 'Midnight', dueDate: { year: 2026, month: 2, day: 3 }, dueTime: {} }] });
  };
  const result = await syncGoogle({ credential, generation: 'g', mappings: [{ external_course: '123' }, { external_course: '999' }] },
    'owner', async value => { rotated = value; });
  assert.ok(rotated && rotated.startsWith('v1.'));
  assert.deepEqual(result.catalog, [{ id: '123', name: 'Data Structures', section: 'B', link: 'https://classroom.google.com/c/123' },
    { id: '456', name: 'Unmapped' }]);
  assert.deepEqual(result.courses, ['123'], 'courses no longer in the catalog are not treated as fully read');
  assert.equal(result.warning, 'google_submission_permission');
  assert.equal(result.work[0].due, '2026-02-03T23:59:00.000Z');
  assert.equal(result.work[1].due, '2026-02-03T00:00:00.000Z');
  assert.equal(googleDeadline({ dueDate: { year: 2026, month: 2, day: 30 } }), null);

  const failing = (status, body, headers = {}) => async () => new Response(JSON.stringify(body), { status, headers });
  const codes = [];
  for (const [status, body] of [[403, { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } }],
    [403, { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } }],
    [403, { error: { status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } }],
    [429, { error: { status: 'RESOURCE_EXHAUSTED' } }], [503, {}]]) {
    globalThis.fetch = async url => new URL(url).pathname === '/token' ? Response.json({ access_token: 'a' }) : failing(status, body, { 'retry-after': '7' })();
    await syncGoogle({ credential, generation: 'g', mappings: [] }, 'owner', async () => {})
      .then(() => codes.push('ok'), error => codes.push(error.code + ':' + error.retrySeconds));
  }
  assert.deepEqual(codes, ['google_api_disabled:null', 'google_scope:null', 'google_permission:null', 'google_rate_limited:7', 'google_unavailable:7']);
  globalThis.fetch = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  await assert.rejects(syncGoogle({ credential, generation: 'g', mappings: [] }, 'owner', async () => {}), error => error.code === 'reconnect');

  const revoked = [];
  const warnings = [];
  t.mock.method(console, 'warn', value => warnings.push(value));
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/token') return Response.json({ access_token: 'secret-access', refresh_token: 'secret-refresh', scope: 'openid https://www.googleapis.com/auth/classroom.courses.readonly' });
    if (path === '/revoke') { revoked.push(init.body.get('token')); return new Response(null); }
    return Response.json({ sub: 'subject' });
  };
  await assert.rejects(exchangeGoogle('code', 'v'.repeat(48), 'owner'), error => error.code === 'google_scope');
  assert.deepEqual(revoked, ['secret-refresh'], 'an incomplete grant is revoked instead of stored');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /classroom\.courses\.readonly$/);
  assert.doesNotMatch(warnings[0], /secret-access|secret-refresh/);
  globalThis.fetch = async url => new URL(url).pathname === '/token'
    ? Response.json({ access_token: 'a', refresh_token: 'r',
      scope: scopes.replace('coursework.me.readonly', 'student-submissions.me.readonly') }) : Response.json({ sub: 'renamed' });
  assert.equal((await exchangeGoogle('code', 'v'.repeat(48), 'owner')).subject, 'renamed', 'an equivalent permission name is accepted');
  globalThis.fetch = async url => new URL(url).pathname === '/token'
    ? Response.json({ access_token: 'a', refresh_token: 'r', scope: scopes }) : Response.json({ sub: 'subject' });
  const grant = await exchangeGoogle('code', 'v'.repeat(48), 'owner');
  assert.equal(grant.subject, 'subject');
  assert.match(grant.encrypted, /^v1\./);
});

test('Classroom courses auto-match subjects by code or name and return null without a match', () => {
  const subjects = [{ id: 'ds', code: 'CS301', name: 'Data Structures' }, { id: 'st', code: 'ST302', name: 'Applied Statistics' },
    { id: 'os', code: 'CS305', name: 'Operating Systems' }, { id: 'os2', code: 'CS306', name: 'Operating Systems Lab' }];
  assert.equal(matchClassroomCourse({ name: 'Data Structures' }, subjects), 'ds');
  assert.equal(matchClassroomCourse({ name: 'CS301 - Section A' }, subjects), 'ds');
  assert.equal(matchClassroomCourse({ name: 'Statistics 2026', section: 'Div B' }, subjects), 'st');
  assert.equal(matchClassroomCourse({ name: 'Physical Education' }, subjects), null);
  assert.equal(matchClassroomCourse({ name: 'operating systems' }, subjects), 'os');
});
