'use client';

import { useState } from 'react';
import { accountFetch, errorMessage } from '../account-client';
import { Icon } from '../icons';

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
  return <div className="settings">
    {busy && <p role="status" className="notice info settings-feedback">Please wait…</p>}
    {feedback && <p className={'notice settings-feedback'+(feedback.error ? '' : ' success')} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    <section className="card settings-section" aria-labelledby="export-heading">
      <div className="settings-intro">
        <h2 id="export-heading">Export your data</h2>
        <p>Your profile, academic records, deadlines, study plans and tutor history as one JSON file</p>
      </div>
      <ul className="rows export-list">
        <li>
          <div><strong>Records only</strong><small>Everything except the files you uploaded</small></div>
          <button disabled={busy} onClick={() => void perform(async () => {
            const payload = await accountFetch('account/export');
            const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
            const download = document.createElement('a');
            download.href = url;
            download.download = 'student-tracker-export.json';
            download.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setFeedback({ error: false, text: 'Export downloaded.' });
          })}><Icon name="download" />Download JSON</button>
        </li>
        <li>
          <div><strong>Records and files</strong><small>Includes uploaded originals, encoded as Base64</small></div>
          <a className="button" href="/api/v1/account/export?include=documents"><Icon name="download" />Download JSON with original documents</a>
        </li>
      </ul>
    </section>
    <section className="card settings-section settings-danger" aria-labelledby="delete-heading">
      <div className="settings-intro">
        <h2 id="delete-heading">Delete your account</h2>
        <p>Deletion is permanent. You can export your data first.</p>
      </div>
      <div>
        <dl className="fact-list">
          <div><dt>Deleted</dt><dd>Your sign-in, student profile, semesters, academic records, private documents, tutor history and revision history, from the active database</dd></div>
          <div><dt>Backups</dt><dd>Copies expire on the project’s backup schedule</dd></div>
        </dl>
        {deletionEnabled ? <button className={sent ? undefined : 'danger'} disabled={busy} onClick={() => void perform(async () => {
          await accountFetch('account/deletion', 'POST', {});
          setSent(true);
          setFeedback({ error: false, text: 'A code was sent to your verified email. Use it within ten minutes.' });
        })}>{sent ? 'Request another deletion code' : 'Email me a deletion code'}</button> : <p className="hint">Account deletion requires verified email delivery, which is unavailable in this workspace.</p>}
        {deletionEnabled && sent && <form className="confirm-form" onSubmit={event => {
          event.preventDefault();
          const body = Object.fromEntries(new FormData(event.currentTarget));
          void perform(async () => {
            await accountFetch('account/deletion', 'DELETE', body);
            window.location.replace('/auth/login?notice=deleted');
          });
        }}>
          <label>Email code <input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6,10}" required /></label>
          <label>Type DELETE to confirm <input name="confirmation" autoComplete="off" pattern="DELETE" required /></label>
          <div><button className="danger solid" disabled={busy}>Permanently delete my account</button></div>
        </form>}
      </div>
    </section>
  </div>;
}
