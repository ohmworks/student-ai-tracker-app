import { mutationResult } from '../contracts/mutations';
import type { Json } from '../types/database.generated';
import 'server-only';
import type { ZodType } from 'zod';
import { appOrigin } from '../auth-policy';
import { uuid } from '../contracts/schemas';
import { authenticatedStudent } from './auth';
import { failure, success } from './http';

export type Student = NonNullable<Awaited<ReturnType<typeof authenticatedStudent>>>;
type AccountHandler = (student: Student, requestId: string) => Promise<Response>;

export async function accountRequest(handler: AccountHandler) {
  const requestId = crypto.randomUUID();
  try {
    const student = await authenticatedStudent();
    if (!student) return failure('UNAUTHENTICATED', 'Your session ended. Sign in again.', requestId);
    return await handler(student, requestId);
  } catch {
    return failure('EXTERNAL_SERVICE_UNAVAILABLE', 'Account services are temporarily unavailable. Try again.', requestId);
  }
}

export function limited(requestId: string) {
  const response = failure('RATE_LIMITED', 'Too many requests. Wait one minute and retry.', requestId);
  response.headers.set('Retry-After', '60');
  return response;
}

export async function accountLimit(student: Student, requestId: string, bucket: 'sensitive' | 'export') {
  const { data, error } = await student.db.rpc('account_rate', { bucket });
  if (error) throw error;
  return data === true ? null : limited(requestId);
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 } as const;
  let size = 0;
  let raw = '';
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 65536) {
      await reader.cancel();
      return { status: 413 } as const;
    }
    raw += decoder.decode(value, { stream: true });
  }
  try { return { body: JSON.parse(raw + decoder.decode()) }; }
  catch { return { status: 400 } as const; }
}

export function accountMutation<T>(
  request: Request, schema: ZodType<T>,
  handler: (student: Student, requestId: string, body: T, key: string) => Promise<Response>,
) {
  return accountRequest(async (student, requestId) => {
    if (request.headers.get('origin') !== appOrigin()) return failure('PERMISSION_DENIED', 'Request origin was denied.', requestId);
    const key = uuid.safeParse(request.headers.get('idempotency-key'));
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !key.success) {
      return failure('VALIDATION_ERROR', 'Use JSON and a UUID Idempotency-Key.', requestId);
    }
    const raw = await readBody(request);
    if (raw.status) return failure('VALIDATION_ERROR', raw.status === 413 ? 'Request is too large.' : 'Invalid JSON.', requestId, raw.status);
    const parsed = schema.safeParse(raw.body);
    if (!parsed.success) return failure('VALIDATION_ERROR', 'Check the supplied fields and try again.', requestId);
    return handler(student, requestId, parsed.data, key.data);
  });
}

export async function writeAccount<T>(student: Student, requestId: string, operation: 'profile' | 'semester' | 'active', key: string, body: unknown, schema: ZodType<T>) {
  const { data: raw, error } = await student.db.rpc('account_write', { operation, request_key: key, body: body as Json });
  if (error?.code === '23514') return failure('VALIDATION_ERROR', 'Check the supplied fields and try again.', requestId);
  if (error) throw error;
  const data = mutationResult.parse(raw);
  switch (data.status) {
    case 200: case 201: return success(schema.parse(data.data), requestId, { status: data.status });
    case 404: return failure('RESOURCE_NOT_FOUND', 'The semester was not found.', requestId);
    case 409: return failure('RESOURCE_CONFLICT', 'The data changed or this request conflicts with a prior one. Reload and try again.', requestId);
    case 429: return limited(requestId);
    default: return failure('INTERNAL_ERROR', 'The account change could not be saved.', requestId);
  }
}

