import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { appOrigin } from '../auth-policy';
import { ProviderError } from './ai-provider';

const scopes = ['openid','https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly'];
// Google may name a granted permission differently from the request; any name in a row covers that row.
const accepted = [['classroom.courses.readonly','classroom.courses'],
  ['classroom.coursework.me.readonly','classroom.coursework.me','classroom.student-submissions.me.readonly']]
  .map(names => names.map(name => 'https://www.googleapis.com/auth/'+name));
const callback = () => new URL('/api/v1/classroom/callback', appOrigin()).href;
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(), scope: z.string().optional() });
const oauthClient = () => ({
  client_id: process.env.TRACKER_GOOGLE_CLIENT_ID ?? '', client_secret: process.env.TRACKER_GOOGLE_CLIENT_SECRET ?? '',
});
const key = () => Buffer.from(process.env.TRACKER_CLASSROOM_TOKEN_KEY ?? '', 'base64');
export const stateDigest = (value: string) => createHash('sha256').update(value).digest('hex');
export function googleConsent() {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: oauthClient().client_id, redirect_uri: callback(), response_type: 'code',
    scope: scopes.join(' '), access_type: 'offline', prompt: 'consent', state,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString();
  return { url: url.href, digest: stateDigest(state), verifier };
}
export function encryptRefresh(refresh: string, owner: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(owner));
  const bytes = Buffer.concat([cipher.update(refresh, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), bytes.toString('base64url')].join('.');
}
function decryptRefresh(value: string, owner: string) {
  const [version, iv, tag, bytes] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !bytes) throw new ProviderError('reconnect');
  try {
    const cipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    cipher.setAAD(Buffer.from(owner));
    cipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([cipher.update(Buffer.from(bytes, 'base64url')), cipher.final()]).toString('utf8');
  } catch { throw new ProviderError('reconnect'); }
}
async function googleFetch(url: string | URL, init: RequestInit, signal: AbortSignal) {
  try { return await fetch(url, { ...init, signal, redirect: 'error', cache: 'no-store' }); }
  catch { throw new ProviderError('google_unavailable', 45); }
}
async function tokens(params: Record<string,string>, signal: AbortSignal) {
  const response = await googleFetch(tokenEndpoint, { method: 'POST',
    body: new URLSearchParams({ ...oauthClient(), ...params }) }, signal);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    if (error.error === 'invalid_grant') throw new ProviderError('reconnect');
    throw await googleError(response);
  }
  return tokenSchema.parse(await response.json());
}
// Safe codes only: Google's message text is never shown or stored.
async function googleError(response: Response) {
  const status = response.status;
  if (status === 401) return new ProviderError('reconnect');
  if (status === 403) {
    const text = await response.text().catch(() => '');
    if (/SERVICE_DISABLED|accessNotConfigured|has not been used in project/.test(text)) return new ProviderError('google_api_disabled');
    if (/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|insufficient authentication scopes/i.test(text)) return new ProviderError('google_scope');
    if (/RATE_LIMIT_EXCEEDED|rateLimitExceeded|userRateLimitExceeded|quota/i.test(text)) return new ProviderError('google_rate_limited', 120);
    return new ProviderError('google_permission');
  }
  return new ProviderError(status === 429 ? 'google_rate_limited' : 'google_unavailable', status === 429 || status >= 500
    ? Math.min(3600, Number(response.headers.get('retry-after')) || 45) : null);
}
export async function exchangeGoogle(code: string, verifier: string, owner: string) {
  const signal = AbortSignal.timeout(15000);
  const grant = await tokens({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: callback() }, signal);
  if (!grant.refresh_token) throw new ProviderError('reconnect');
  // Granular consent lets a student untick a scope; an incomplete grant cannot sync.
  const granted = new Set(grant.scope?.split(' ') ?? scopes);
  if (accepted.some(names => !names.some(name => granted.has(name)))) {
    // Permission names only, so a failed connection can be diagnosed. Never log the tokens.
    console.warn('Classroom connection refused. Google granted: '+[...granted].join(' '));
    await googleFetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: grant.refresh_token }) },
      signal).catch(() => {});
    throw new ProviderError('google_scope');
  }
  const profile = await googleFetch('https://openidconnect.googleapis.com/v1/userinfo',
    { headers: { Authorization: 'Bearer ' + grant.access_token } }, signal);
  if (!profile.ok) throw await googleError(profile);
  const { sub } = z.object({ sub: z.string().min(1).max(255) }).parse(await profile.json());
  return { subject: sub, encrypted: encryptRefresh(grant.refresh_token, owner) };
}
export async function revokeGoogle(encrypted: string, owner: string) {
  const token = decryptRefresh(encrypted, owner);
  await googleFetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }) },
    AbortSignal.timeout(7000));
}
async function googlePages<T>(path: string, field: string, token: string, params: Record<string,string>, schema: z.ZodType<T>, signal: AbortSignal) {
  const items: T[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 25; page++) {
    const url = new URL('https://classroom.googleapis.com/v1/' + path);
    url.search = new URLSearchParams({ ...params, pageSize: '100', ...(pageToken ? { pageToken } : {}) }).toString();
    const response = await googleFetch(url, { headers: { Authorization: 'Bearer ' + token } }, signal);
    if (!response.ok) throw await googleError(response);
    const payload = await response.json();
    items.push(...z.array(schema).parse(payload[field] ?? []));
    pageToken = z.string().optional().parse(payload.nextPageToken);
    if (!pageToken) return items;
  }
  throw new ProviderError('google_limit');
}
const courseId = z.string().regex(/^\d{1,40}$/);
const workFields = z.object({ id: z.string().min(1).max(100), title: z.string().trim().min(1), alternateLink: z.string().optional(),
  dueDate: z.object({ year: z.number().int().min(1900).max(9999), month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31) }).optional(),
  dueTime: z.object({ hours: z.number().int().min(0).max(23).default(0), minutes: z.number().int().min(0).max(59).default(0),
    seconds: z.number().int().min(0).max(59).default(0) }).optional(),
});
// Classroom due dates and times are UTC. A date without a time is treated as the end of that UTC day.
export function googleDeadline({ dueDate, dueTime }: Pick<z.infer<typeof workFields>, 'dueDate'|'dueTime'>) {
  if (!dueDate) return null;
  const { year, month, day } = dueDate;
  const time = dueTime ?? { hours: 23, minutes: 59, seconds: 0 };
  const result = new Date(Date.UTC(year, month-1, day, time.hours, time.minutes, time.seconds));
  return result.getUTCMonth() === month-1 ? result.toISOString() : null;
}
const classroomLink = (value?: string) =>
  value && value.length <= 800 && /^https:\/\/classroom\.google\.com\//.test(value) ? value : null;
export type ClassroomPayload = { credential: string; generation: string; mappings: { external_course: string }[] };
export async function syncGoogle(payload: ClassroomPayload, owner: string, rotated: (credential: string) => Promise<void>) {
  const signal = AbortSignal.timeout(48000);
  const refresh = decryptRefresh(payload.credential, owner);
  const grant = await tokens({ grant_type: 'refresh_token', refresh_token: refresh }, signal);
  if (grant.refresh_token && grant.refresh_token !== refresh) await rotated(encryptRefresh(grant.refresh_token, owner));
  const courses = await googlePages('courses','courses',grant.access_token,
    { studentId: 'me', courseStates: 'ACTIVE', fields: 'nextPageToken,courses(id,name,section,alternateLink)' },
    z.object({ id: courseId, name: z.string().min(1).max(500), section: z.string().optional(), alternateLink: z.string().optional() }), signal);
  const catalog = courses.slice(0, 200).map(({ id, name, section, alternateLink }) => ({ id, name: name.slice(0,160),
    ...(section?.trim() ? { section: section.trim().slice(0,120) } : {}),
    ...(classroomLink(alternateLink) ? { link: classroomLink(alternateLink)! } : {}) }));
  const work: { course: string; id: string; title: string; link: string | null; due: string | null; submission: string | null }[] = [];
  const synced: string[] = [];
  let permissionLimited = false;
  for (const mapping of payload.mappings) {
    const course = courseId.parse(mapping.external_course);
    if (!courses.some(item => item.id === course)) continue;
    const assignments = await googlePages('courses/'+course+'/courseWork','courseWork',grant.access_token,
      { courseWorkStates: 'PUBLISHED', fields: 'nextPageToken,courseWork(id,title,alternateLink,dueDate,dueTime)' }, workFields, signal);
    const submissionStatus = new Map<string,string>();
    try {
      const submissions = await googlePages('courses/'+course+'/courseWork/-/studentSubmissions','studentSubmissions',
        grant.access_token, { userId: 'me', fields: 'nextPageToken,studentSubmissions(courseWorkId,state)' },
        z.object({ courseWorkId: z.string(), state: z.string().max(80).optional() }), signal);
      for (const row of submissions) if (row.state) submissionStatus.set(row.courseWorkId, row.state);
    } catch (error) {
      if (!(error instanceof ProviderError) || error.code !== 'google_permission') throw error;
      permissionLimited = true;
    }
    for (const item of assignments) {
      work.push({ course, id: item.id, title: item.title.slice(0,120),
        link: classroomLink(item.alternateLink),
        due: googleDeadline(item), submission: submissionStatus.get(item.id) ?? null });
      if (work.length > 2500) throw new ProviderError('google_limit');
    }
    synced.push(course);
  }
  // courses lists every mapped course read completely, so missing coursework there was deleted or unpublished.
  return { generation: payload.generation, catalog, courses: synced, work,
    warning: permissionLimited ? 'google_submission_permission' : null };
}
