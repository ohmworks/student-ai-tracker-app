'use client';

import { useActionState, useState } from 'react';
import { passwordHint, passwordRule } from '../../auth-policy';
import { authAction } from './actions';

const labels: Record<string, string> = {
  login: 'Sign in', register: 'Create account', google: 'Continue with Google',
  forgot: 'Send reset link', resend: 'Resend verification email', reset: 'Update password',
  confirm: 'Continue', logout: 'Sign out',
};
const pendingLabels: Record<string, string> = {
  login: 'Signing in', register: 'Creating account', google: 'Opening Google', forgot: 'Sending', resend: 'Sending',
  reset: 'Updating password', confirm: 'Confirming', logout: 'Signing out',
};

export function AuthForm({ mode, next, token, type }: { mode: string; next?: string; token?: string; type?: string }) {
  const [state, submit, pending] = useActionState(authAction, { message: '' });
  // React clears the form after each attempt. Keep the names so only the password is retyped.
  const [entered, setEntered] = useState({ identifier: '', username: '', email: '' });
  const email = ['register', 'forgot', 'resend'].includes(mode);
  const password = ['login', 'register', 'reset'].includes(mode);
  return <form action={submit} className="fields" onSubmit={event => {
    const values = new FormData(event.currentTarget);
    const value = (name: string) => String(values.get(name) ?? '');
    setEntered({ identifier: value('identifier'), username: value('username'), email: value('email') });
  }}>
    <input type="hidden" name="mode" value={mode} />
    {next && <input type="hidden" name="next" value={next} />}
    {token && <input type="hidden" name="token_hash" value={token} />}
    {type && <input type="hidden" name="type" value={type} />}
    {mode === 'login' && <label>Email or username <input name="identifier" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} defaultValue={entered.identifier} required /></label>}
    {mode === 'register' && <label>Username <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={30} defaultValue={entered.username} required /></label>}
    {email && <label>Email <input name="email" type="email" autoComplete="email" maxLength={254} defaultValue={entered.email} required /></label>}
    {password && <label>Password <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} pattern={mode === 'login' ? undefined : passwordRule} title={mode === 'login' ? undefined : passwordHint} required /></label>}
    {mode === 'reset' && <label>Confirm password <input name="confirm_password" type="password" autoComplete="new-password" required /></label>}
    {['register', 'reset'].includes(mode) && <p className="hint">{passwordHint}</p>}
    {mode === 'register' && <label className="form-trap" aria-hidden="true">Website <input name="website" tabIndex={-1} autoComplete="off" /></label>}
    <button className={mode === 'google' || mode === 'logout' ? undefined : 'primary'} disabled={pending}>{pending ? pendingLabels[mode] : labels[mode]}</button>
    {state.message && <p role={state.ok ? 'status' : 'alert'}>{state.message}</p>}
  </form>;
}
