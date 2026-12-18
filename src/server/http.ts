import 'server-only';
import type { errorCodes } from '../contracts/schemas';
type Code = typeof errorCodes[number];
const statuses: Record<Code, number> = { UNAUTHENTICATED: 401, PERMISSION_DENIED: 403, VALIDATION_ERROR: 422, RESOURCE_NOT_FOUND: 404, RESOURCE_CONFLICT: 409, RATE_LIMITED: 429, EXTERNAL_SERVICE_UNAVAILABLE: 503, PROCESSING_FAILED: 502, INTERNAL_ERROR: 500 };
export function failure(code: Code, message: string, requestId: string, status = statuses[code], headers: Record<string, string> = {}) {
  return Response.json({ error: { code, message, details: null }, meta: { requestId } }, { status, headers: { ...headers, 'Cache-Control': 'private, no-store' } });
}
export function success(data: unknown, requestId: string, options: { status?: number; nextCursor?: string | null } = {}) {
  return Response.json({ data, meta: { requestId, nextCursor: options.nextCursor } }, { status: options.status, headers: { 'Cache-Control': 'private, no-store' } });
}
