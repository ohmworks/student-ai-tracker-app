'use client';

import { useState } from 'react';
import { accountFetch, errorMessage } from '../account-client';

export function SecuritySettings({ deletionEnabled }: { deletionEnabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  async function perform(operation: () => Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try { await operation(); }
    catch (error) { setFeedback({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }
  return <>
    <section className="card account-form">
      <h2>Export your data</h2>
      <p>Download your profile, academic records, deadlines, study plans and tutor history as JSON. The full export includes uploaded originals as Base64.</p>
      <button disabled={busy} onClick={() => void perform(async () => {
        const payload = await accountFetch('account/export');
        const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
        const download = document.createElement('a');
        download.href = url;
        download.download = 'student-tracker-export.json';
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setFeedback({ error: false, text: 'Export downloaded.' });
      })}>Download JSON</button>
      <a className="button secondary" href="/api/v1/account/export?include=documents">Download JSON with original documents</a>
    </section>
    <section className="card account-form danger-zone">
      <h2>Delete your account</h2>
      <p>Permanent deletion removes your sign-in, student profile, semesters, academic records, private documents, tutor history and revision history from the active database. Backup copies expire on the project’s backup schedule. You can export your data first.</p>
      {deletionEnabled ? <button disabled={busy} onClick={() => void perform(async () => {
        await accountFetch('account/deletion', 'POST', {});
        setSent(true);
        setFeedback({ error: false, text: 'A code was sent to your verified email. Use it within ten minutes.' });
      })}>{sent ? 'Request another deletion code' : 'Email me a deletion code'}</button> : <p>Account deletion requires verified email delivery, which is unavailable in this workspace.</p>}
      {deletionEnabled && sent && <form className="fields" onSubmit={event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        void perform(async () => {
          await accountFetch('account/deletion', 'DELETE', body);
          window.location.replace('/auth/login?notice=deleted');
        });
      }}>
        <label>Email code <input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" required /></label>
        <label>Type DELETE to confirm <input name="confirmation" autoComplete="off" pattern="DELETE" required /></label>
        <button className="danger" disabled={busy}>Permanently delete my account</button>
      </form>}
    </section>
    {busy && <p role="status" className="notice">Please wait…</p>}
    {feedback && <p className={'notice'+(feedback.error ? '' : ' success')} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
  </>;
}
