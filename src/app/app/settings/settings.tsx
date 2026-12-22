'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { z } from 'zod';
import type { profileResponse, semesterResponse } from '../../../contracts/accounts';
import Link from 'next/link';
import { accountFetch, errorMessage } from '../account-client';
import { Icon } from '../icons';
import { Badge, prettyDate } from '../ui';

type Profile = z.infer<typeof profileResponse>;
type Semester = z.infer<typeof semesterResponse>;
const profileFields = { display_name: 'Full name', college: 'College', university: 'University',
  course_branch: 'Course or branch', academic_year: 'Academic year', timezone: 'Timezone', enrollment_number: 'Enrollment number' } as const;
const longDate = { day: 'numeric', month: 'short', year: 'numeric' } as const;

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
  const locked = busy || loading;
  return <div className="settings">
    {loading && <p role="status" className={profile ? 'hint' : 'sr-only'}>Loading your settings…</p>}
    {loading && !profile && <div className="skeleton skeleton-panel" aria-hidden="true" />}
    {feedback && <p className={'notice settings-feedback'+(feedback.error ? '' : ' success')} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    {!loading && !profile && <button className="settings-retry" onClick={() => void load()} disabled={busy}>Try again</button>}
    {profile && <>
      <section className="card settings-section" aria-labelledby="profile-heading">
        <div className="settings-intro">
          <h2 id="profile-heading">{profile.college ? 'Student profile' : 'Complete your student profile'}</h2>
          <p>Your college details, default attendance target and daily reminders</p>
          <button className="plain" onClick={() => void load()} disabled={locked}><Icon name="refresh" />Reload saved settings</button>
        </div>
        <form key={profile.id + profile.updated_at} className="form-grid" onSubmit={(event: FormEvent<HTMLFormElement>) => {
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
            return <div className="field" key={key}>
              <label>{label}{key === 'enrollment_number' ? ' (optional, private)' : ''}
                <input name={key} defaultValue={profile[field] ?? ''} maxLength={120} required={key !== 'enrollment_number'}
                  aria-describedby={key === 'timezone' ? 'timezone-help' : undefined} />
              </label>
              {key === 'timezone' && <p id="timezone-help" className="hint">Such as Asia/Kolkata or America/New_York</p>}
            </div>;
          })}
          <label>Attendance target (%) <input name="attendance_target_bps" type="number" min="0.01" max="100" step="0.01" defaultValue={profile.attendance_target_bps / 100} required /></label>
          <label className="check wide"><input name="reminders_enabled" type="checkbox" defaultChecked={profile.reminders_enabled} /> Enable daily attendance reminders</label>
          <div className="wide"><button className="primary" disabled={locked}>{busy ? 'Please wait…' : 'Save profile'}</button></div>
        </form>
      </section>

      <section className="card settings-section" aria-labelledby="semesters-heading">
        <div className="settings-intro">
          <h2 id="semesters-heading">Semesters</h2>
          <p>{active ? 'Active semester: ' + active.name : profile.active_semester_id ? 'An active semester is saved. Load more semesters to see it.' : 'Choose an active semester after adding one.'}</p>
          <Link href="/app/onboarding" className="button">Set up a semester</Link>
        </div>
        <div>
          {!semesters.length && <p>You have no semesters yet</p>}
          {semesters.length > 0 && <ul className="rows semester-list">{semesters.map(semester =>
            <li key={semester.id}>
              <div><strong>{semester.name}</strong><small>{prettyDate(semester.starts_on, longDate)} to {prettyDate(semester.ends_on, longDate)}</small></div>
              {semester.archived_at ? <Badge>Archived</Badge> : profile.active_semester_id === semester.id ? <Badge tone="accent">Active</Badge> :
                <button disabled={locked} aria-label={'Make ' + semester.name + ' active'} onClick={() => void perform(async () => {
                  const result = await write<Profile>('semesters/active', { semester_id: semester.id }, 'PUT');
                  setProfile(result);
                }, 'Active semester saved.')}>Make active</button>}
            </li>)}</ul>}
          {cursor && <button className="semester-more" disabled={locked} onClick={() => void perform(async () => {
            const result = await accountFetch<Semester[]>('semesters?cursor=' + encodeURIComponent(cursor));
            setSemesters(current => [...current, ...result.data.filter(row => !current.some(item => item.id === row.id))]);
            setCursor(result.meta.nextCursor ?? null);
          })}>Load more semesters</button>}
          <form className="form-grid semester-form" aria-labelledby="add-semester-heading" onSubmit={event => {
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
            <h3 id="add-semester-heading" className="wide">Add a semester</h3>
            <label className="wide">Semester name <input name="name" maxLength={120} required /></label>
            <label>Start date <input name="starts_on" type="date" required /></label>
            <label>End date <input name="ends_on" type="date" required /></label>
            <div className="wide"><button disabled={locked}>{busy ? 'Please wait…' : 'Add semester'}</button></div>
          </form>
        </div>
      </section>

      <section className="card settings-section settings-danger" aria-labelledby="danger-zone">
        <div className="settings-intro">
          <h2 id="danger-zone">Danger zone</h2>
          <p>A reset is permanent. If you may need this data, <Link href="/app/security">export it from Account security</Link> first.</p>
        </div>
        <div>
          <h3>Reset workspace data</h3>
          <dl className="fact-list">
            <div><dt>Deleted</dt><dd>Every semester, subject, timetable, class, attendance mark, task, document, study session, tutor conversation, notification and Google Classroom link</dd></div>
            <div><dt>Kept</dt><dd>Your sign-in and profile, so you can set up a fresh semester</dd></div>
          </dl>
          {!resetting ? <button className="danger" disabled={locked} onClick={() => setResetting(true)}>Reset workspace data…</button> :
            <form className="confirm-form" onSubmit={event => {
              event.preventDefault();
              const form = event.currentTarget;
              void perform(async () => {
                await accountFetch('account/reset', 'POST', { confirmation: String(new FormData(form).get('confirmation')) });
                setResetting(false);
                await load();
              }, 'Workspace data was reset. Set up a semester to start again.');
            }}>
              <label>Type RESET to confirm <input name="confirmation" autoComplete="off" pattern="RESET" required autoFocus /></label>
              <div className="inline-actions">
                <button className="danger solid" disabled={busy}>{busy ? 'Resetting…' : 'Permanently reset workspace'}</button>
                <button type="button" disabled={busy} onClick={() => setResetting(false)}>Cancel</button>
              </div>
            </form>}
        </div>
      </section>
    </>}
  </div>;
}
