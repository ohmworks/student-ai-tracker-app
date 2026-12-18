'use client';
import type { documentKinds } from '../../contracts/study';

export async function studyFetch<T>(path: string, body: unknown, method = 'POST', key = crypto.randomUUID()) {
  const send = () => fetch('/api/v1/'+path, { method,
    headers: { 'Content-Type':'application/json', 'Idempotency-Key':key }, body:JSON.stringify(body) });
  const response = await (path==='study' ? send().catch(send) : send());
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message ?? 'This change could not be saved. Try again.');
  return payload.data as T;
}
export async function uploadDocument(file: File, semester: string, kind: typeof documentKinds[number], course?: string, key = crypto.randomUUID()) {
  const send = () => fetch('/api/v1/study/documents', { method:'POST',
    headers: { 'Content-Type':'application/octet-stream', 'Idempotency-Key':key, 'X-Semester':semester,
      'X-Document-Kind':kind, 'X-Filename':encodeURIComponent(file.name), ...(course ? { 'X-Course':course } : {}) }, body:file });
  const response = await send().catch(send);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message ?? 'Upload failed. Try again.');
  return payload.data as { id:string };
}
export function formText(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}
export function formNumber(form: FormData, name: string) {
  const value = formText(form,name);
  return value === '' ? null : Number(value);
}
