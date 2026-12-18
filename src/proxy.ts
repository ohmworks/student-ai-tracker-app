import { supabaseConnection } from './server/environment';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { appOrigin } from './auth-policy';

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseConnection();
  response.headers.set('Cache-Control', 'private, no-store');
  if (!url || !key) return response; // Protected handlers still fail closed.
  const client = createServerClient(url, key, { cookieOptions: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }, cookies: {
    getAll: () => request.cookies.getAll(),
    setAll: values => {
      for (const { name, value } of values) request.cookies.set(name, value);
      response = NextResponse.next({ request });
      for (const { name, value, options } of values) response.cookies.set(name, value, options);
    },
  } });
  const result = request.nextUrl.pathname.startsWith('/auth/') ? null : await client.auth.getUser().catch(() => null);
  response.headers.set('Cache-Control', 'private, no-store');
  if (request.nextUrl.pathname === '/app' || request.nextUrl.pathname.startsWith('/app/')) {
    const destination = request.nextUrl.pathname + request.nextUrl.search;
    if (result && !result.data.user && (!result.error || (result.error.status && result.error.status < 500))) {
      try {
        const login = new URL('/auth/login', appOrigin());
        login.searchParams.set('next', destination);
        const signedOut = NextResponse.redirect(login);
        signedOut.headers.set('Cache-Control', 'private, no-store');
        for (const cookie of response.cookies.getAll()) signedOut.cookies.set(cookie);
        return signedOut;
      } catch { /* The workspace layout handles missing configuration. */ }
    }
    const inbound = new Headers(request.headers);
    inbound.set('x-tracker-return', destination);
    // Preserve session cookie mutations while forwarding a server-derived return destination.
    const routed = NextResponse.next({ request: { headers: inbound } });
    for (const cookie of response.cookies.getAll()) routed.cookies.set(cookie);
    routed.headers.set('Cache-Control', 'private, no-store');
    return routed;
  }
  return response;
}
export const config = { matcher: ['/app/:path*', '/api/:path*', '/auth/:path*'] };


