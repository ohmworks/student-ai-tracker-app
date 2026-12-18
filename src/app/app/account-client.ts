'use client';

export class AccountError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function accountFetch<T>(path: string, method = 'GET', body?: unknown, key?: string) {
  const response = await fetch('/api/v1/' + path, {
    method, cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json', 'Idempotency-Key': key ?? crypto.randomUUID() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      window.location.assign('/auth/login?next=' + encodeURIComponent(window.location.pathname + window.location.search));
    }
    throw new AccountError(payload.error?.message ?? 'The request could not be completed.', response.status);
  }
  return payload as { data: T; meta: { nextCursor?: string | null } };
}

export function errorMessage(error: unknown) {
  return error instanceof AccountError ? error.message : 'Could not contact account services. Try again.';
}
