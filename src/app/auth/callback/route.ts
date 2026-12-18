import { cookies } from 'next/headers';
import { appOrigin, safeReturn } from '../../../auth-policy';
import { returnCookie, shortCookie } from '../../../server/auth-flow';
import { authenticatedStudent } from '../../../server/auth';
import { openAuthEnabled } from '../../../server/environment';
import { createStudentClient } from '../../../server/supabase';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const code = query.get('code');
  let path = '/auth/login?notice=callback';
  try {
    const jar = await cookies();
    const next = safeReturn(jar.get(returnCookie)?.value);
    jar.set(returnCookie, '', shortCookie(0));
    if (openAuthEnabled() && code && !query.has('error')) {
      const db = await createStudentClient();
      const { error } = await db.auth.exchangeCodeForSession(code);
      if (!error && await authenticatedStudent()) path = next;
    }
  } catch { /* Return a generic callback failure. */ }
  let location = path;
  try { location = new URL(path, appOrigin()).toString(); } catch { location = '/auth/login?notice=callback'; }
  return new Response(null, { status: 303, headers: {
    Location: location, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  } });
}
