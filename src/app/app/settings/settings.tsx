'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { z } from 'zod';
import type { profileResponse, semesterResponse } from '../../../contracts/accounts';
import Link from 'next/link';
import { accountFetch, errorMessage } from '../account-client';

type Profile = z.infer<typeof profileResponse>;
type Semester = z.infer<typeof semesterResponse>;
const profileFields = { display_name: 'Full name', college: 'College', university: 'University',
  course_branch: 'Course or branch', academic_year: 'Academic year', timezone: 'Timezone', enrollment_number: 'Enrollment number' } as const;

export function Settings() {
  const [profile, setProfile] = useState<Profile>();
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const retry = useRef<{ signature: string; key: string; semesterId?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(undefined);
    try {
      const [student, list] = await Promise.all([accountFetch<Profile>('profile'), accountFetch<Semester[]>('semesters')]);
      setProfile(student.data);
      setSemesters(list.data);
      setCursor(list.meta.nextCursor ?? null);
    } catch (error) {
      setFeedback({ error: true, text: errorMessage(error) });
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function perform(operation: () => Promise<void>, message?: string) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await operation();
      if (message) setFeedback({ error: false, text: message });
    } catch (error) { setFeedback({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  function write<T>(path: string, body: Record<string, unknown>, method: string, create = false) {
    const signature = JSON.stringify([path, body]);
    const attempt = retry.current?.signature === signature ? retry.current : {
      signature, key: crypto.randomUUID(), semesterId: create ? crypto.randomUUID() : undefined,
    };
    retry.current = attempt;
    return accountFetch<T>(path, method, create ? { ...body, id: attempt.semesterId } : body, attempt.key)
      .then(result => { retry.current = null; return result.data; });
  }

  const active = semesters.find(semester => semester.id === profile?.active_semester_id);
  return <>
    {loading && <p role="status">Loading your settings…</p>}
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    {!loading && <button onClick={() => void load()} disabled={busy}>{profile ? 'Reload saved settings' : 'Try again'}</button>}
    {profile && <>
      <section className="card account-form">
        <h2>{profile.college ? 'Student profile' : 'Complete your student profile'}</h2>
        <form key={profile.id + profile.updated_at} className="fields" onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const body = Object.fromEntries(fields);
          void perform(async () => {
            setProfile(await write<Profile>('profile', {
              ...body, enrollment_number: String(body.enrollment_number).trim() || null,
              attendance_target_bps: Math.round(Number(body.attendance_target_bps) * 100),
              reminders_enabled: fields.has('reminders_enabled'), expected_updated_at: profile.updated_at,
            }, 'PATCH'));
          }, 'Profile saved.');
        }}>
          {Object.entries(profileFields).map(([key, label]) => {
            const field = key as keyof typeof profileFields;
            return <label key={key}>{label}{key === 'enrollment_number' ? ' (optional, private)' : ''}
              <input name={key} defaultValue={profile[field] ?? ''} maxLength={120} required={key !== 'enrollment_number'}
                aria-describedby={key === 'timezone' ? 'timezone-help' : undefined} />
            </label>;
          })}
          <p id="timezone-help">Use an IANA timezone such as Asia/Kolkata or America/New_York.</p>
          <label>Attendance target (%) <input name="attendance_target_bps" type="number" min="0.01" max="100" step="0.01" defaultValue={profile.attendance_target_bps / 100} required /></label>
          <label className="check"><input name="reminders_enabled" type="checkbox" defaultChecked={profile.reminders_enabled} /> Enable daily attendance reminders</label>
          <button disabled={busy || loading}>{busy ? 'Please wait…' : 'Save profile'}</button>
        </form>
      </section>
      <section className="card account-form">
        <div className="section-heading"><h2>Semesters</h2><Link href="/app/onboarding">Set up a semester</Link></div>
        <p>{active ? 'Active semester: ' + active.name : profile.active_semester_id ? 'An active semester is saved. Load more semesters to see it.' : 'Choose an active semester after adding one.'}</p>
        {!semesters.length && <p>You have no semesters yet.</p>}
        {semesters.length > 0 && <ul className="semester-list">{semesters.map(semester =>
          <li key={semester.id}><strong>{semester.name}</strong> <span>{semester.starts_on} to {semester.ends_on}</span>
            {semester.archived_at ? <span>Archived</span> : profile.active_semester_id === semester.id ? <span>Active</span> :
              <button disabled={busy || loading} aria-label={'Make ' + semester.name + ' active'} onClick={() => void perform(async () => {
                const result = await write<Profile>('semesters/active', { semester_id: semester.id }, 'PUT');
                setProfile(result);
              }, 'Active semester saved.')}>Make active</button>}
          </li>)}</ul>}
        {cursor && <button disabled={busy || loading} onClick={() => void perform(async () => {
          const result = await accountFetch<Semester[]>('semesters?cursor=' + encodeURIComponent(cursor));
          setSemesters(current => [...current, ...result.data.filter(row => !current.some(item => item.id === row.id))]);
          setCursor(result.meta.nextCursor ?? null);
        })}>Load more semesters</button>}
        <h3>Add a semester</h3>
        <form className="fields" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const body = Object.fromEntries(new FormData(form));
          if (String(body.ends_on) < String(body.starts_on)) {
            setFeedback({ error: true, text: 'End date must be on or after the start date.' });
            return;
          }
          void perform(async () => {
            const created = await write<Semester>('semesters', body, 'POST', true);
            setSemesters(previous => previous.some(row => row.id === created.id) ? previous : [...previous, created]);
            form.reset();
          }, 'Semester added.');
        }}>
          <label>Semester name <input name="name" maxLength={120} required /></label>
          <label>Start date <input name="starts_on" type="date" required /></label>
          <label>End date <input name="ends_on" type="date" required /></label>
          <button disabled={busy || loading}>{busy ? 'Please wait…' : 'Add semester'}</button>
        </form>
      </section>
      <section className="card account-form danger-zone" aria-labelledby="danger-zone">
        <h2 id="danger-zone">Danger zone</h2>
        <h3>Reset workspace data</h3>
        <p>Permanently removes every semester, subject, timetable, class, attendance mark, task, document, study session, tutor conversation, notification and Google Classroom link from this account. Your sign-in and profile stay, so you can set up a fresh semester. Export your data first from Security if you may need it.</p>
        {!resetting ? <button className="danger" disabled={busy || loading} onClick={() => setResetting(true)}>Reset workspace data…</button> :
          <form className="fields" onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            void perform(async () => {
              await accountFetch('account/reset', 'POST', { confirmation: String(new FormData(form).get('confirmation')) });
              setResetting(false);
              await load();
            }, 'Workspace data was reset. Set up a semester to start again.');
          }}>
            <label>Type RESET to confirm <input name="confirmation" autoComplete="off" pattern="RESET" required autoFocus /></label>
            <div className="actions">
              <button className="danger" disabled={busy}>{busy ? 'Resetting…' : 'Permanently reset workspace'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setResetting(false)}>Cancel</button>
            </div>
          </form>}
      </section>
    </>}
  </>;
}
