import type { Database } from '../types/database.generated';
import { supabaseConnection } from './environment';
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function createStudentClient() {
  const { url, key } = supabaseConnection();
  if (!url || !key) throw new Error('AUTH_CONFIGURATION_MISSING');
  const jar = await cookies();
  return createServerClient<Database>(url, key, { cookieOptions: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }, cookies: {
    getAll: () => jar.getAll(),
    setAll: values => { try { for (const { name, value, options } of values) jar.set(name, value, options); } catch { /* Server Components are read-only; proxy refreshes cookies. */ } },
  } });
}



