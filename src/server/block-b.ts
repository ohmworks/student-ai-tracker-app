import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database.generated';
import type { Student } from './account-http';
import { supabaseConnection } from './environment';
import { aiSettings } from './ai-settings';

type Functions = Database['public']['Functions'];
// PostgreSQL function arguments can accept NULL even when the generated signature omits it.
type NullableArgs = {
  block_b_ask: 'image';
  block_b_answer: 'answer_text';
  block_b_classroom_connect: 'google_id' | 'encrypted';
  block_b_classroom_manage: 'external_course_id' | 'local_course';
  block_b_finish_document: 'code' | 'retry_seconds';
  block_b_finish_integration: 'code' | 'retry_seconds';
};
type StudyFunctions = {
  [Name in keyof Functions]: Name extends keyof NullableArgs
    ? Omit<Functions[Name], 'Args'> & {
      Args: {
        [Arg in keyof Functions[Name]['Args']]: Arg extends NullableArgs[Name]
          ? Functions[Name]['Args'][Arg] | null
          : Functions[Name]['Args'][Arg];
      };
    }
    : Functions[Name];
};
type StudyDatabase = Omit<Database, 'public'> & {
  public: Omit<Database['public'], 'Functions'> & { Functions: StudyFunctions };
};
export function studyDb(student: Student) {
  return student.db as unknown as SupabaseClient<StudyDatabase>;
}
export function studyService() {
  const { url } = supabaseConnection();
  const key = process.env.TRACKER_WORKER_SERVICE_KEY;
  if (!url || !key) throw new Error('WORKER_NOT_CONFIGURED');
  return createClient<StudyDatabase>(url, key, { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(12000), cache: 'no-store' }) } });
}
export function workerConfigured() {
  return !!(supabaseConnection().url && process.env.TRACKER_WORKER_SERVICE_KEY && process.env.TRACKER_CRON_SECRET);
}
export function aiConfigured() {
  // Gemini, Groq, OpenRouter, Ollama or Claude; each provider has a default vision model.
  return !!aiSettings();
}
// Classroom syncs inline on page load and "Sync now", so the cron secret is optional here.
export function classroomConfigured() {
  return !!(supabaseConnection().url && process.env.TRACKER_WORKER_SERVICE_KEY && process.env.TRACKER_GOOGLE_CLIENT_ID && process.env.TRACKER_GOOGLE_CLIENT_SECRET &&
    Buffer.from(process.env.TRACKER_CLASSROOM_TOKEN_KEY ?? '', 'base64').length === 32);
}
export function pushPublicKey() {
  return workerConfigured() && process.env.TRACKER_VAPID_PRIVATE_KEY && process.env.TRACKER_VAPID_SUBJECT
    ? process.env.TRACKER_VAPID_PUBLIC_KEY ?? null : null;
}
export const missingStudySchema = (code?: string) => code === 'PGRST202' || code === '42883';
