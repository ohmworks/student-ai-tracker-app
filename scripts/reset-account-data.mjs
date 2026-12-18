// Reset one account's workspace data (keeps the sign-in and student profile).
// Usage: node --env-file=.env.local scripts/reset-account-data.mjs --email <email> [--execute]
// Signs in as that student (password from RESET_ACCOUNT_PASSWORD, or TEST_PASSWORD_A when the email
// matches TEST_EMAIL_A) and calls the owner-scoped RPCs from migration 202612180010_workspace_reset.
// Without --execute nothing is changed: per-table row counts for that student only are printed.
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const email = args[args.indexOf('--email') + 1];
const execute = args.includes('--execute');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const password = process.env.RESET_ACCOUNT_PASSWORD
  ?? (email && email.toLowerCase() === process.env.TEST_EMAIL_A?.toLowerCase() ? process.env.TEST_PASSWORD_A : undefined);
if (!args.includes('--email') || !email || email.startsWith('--')) throw new Error('Pass --email <email>.');
if (!url || !key) throw new Error('Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
if (!password) throw new Error('Set RESET_ACCOUNT_PASSWORD (or TEST_EMAIL_A / TEST_PASSWORD_A for this email).');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const signed = await db.auth.signInWithPassword({ email, password });
if (signed.error) throw new Error('Sign-in failed: ' + (signed.error.code ?? signed.error.status));
const owner = signed.user.id;
const publicTables = ['semesters','courses','timetable_rules','lecture_occurrences','attendance_records','assignments',
  'attendance_policies','academic_exceptions','opening_attendance_balances','onboarding_drafts','academic_revisions'];

try {
  let counts = (await db.rpc('account_workspace_counts')).data;
  if (!counts) {
    // Migration 010 not applied yet: RLS still limits these reads to the signed-in student.
    counts = {};
    for (const table of publicTables) {
      const { count, error } = await db.from(table).select('*', { count: 'exact', head: true }).eq('owner_id', owner);
      counts['public.' + table] = error ? 'unavailable' : count;
    }
    console.log('Migration 202612180010_workspace_reset is not applied: private study tables are not counted and --execute is unavailable.');
  }
  console.table(Object.entries(counts).map(([table, rows]) => ({ table, rows })));
  if (!execute) {
    console.log('Dry run for ' + email + ' only. Re-run with --execute to delete these rows.');
  } else {
    const { data, error } = await db.rpc('account_reset', { confirmation: 'RESET' });
    if (error) throw new Error('Reset failed: ' + error.code + '. Apply migration 202612180010_workspace_reset first.');
    console.table(Object.entries(data).map(([table, rows]) => ({ table, deleted: rows })));
    if (counts['private.block_b_classroom'] > 0) {
      console.log('A Classroom connection was removed. Revoke the app at https://myaccount.google.com/permissions, or use Settings → Reset in the app, which revokes it automatically.');
    }
  }
} finally { await db.auth.signOut({ scope: 'local' }); }
