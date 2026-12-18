'use client';

import { useActionState } from 'react';
import { authAction } from './actions';

const labels: Record<string, string> = {
  login: 'Sign in', register: 'Create account', google: 'Continue with Google',
  forgot: 'Send reset link', resend: 'Resend verification email', reset: 'Update password',
  confirm: 'Continue', logout: 'Sign out',
};

export function AuthForm({ mode, next, token, type }: { mode: string; next?: string; token?: string; type?: string }) {
  const [state, submit, pending] = useActionState(authAction, { message: '' });
  const email = ['login', 'register', 'forgot', 'resend'].includes(mode);
  const password = ['login', 'register', 'reset'].includes(mode);
  return <form action={submit} className="fields">
    <input type="hidden" name="mode" value={mode} />
    {next && <input type="hidden" name="next" value={next} />}
    {token && <input type="hidden" name="token_hash" value={token} />}
    {type && <input type="hidden" name="type" value={type} />}
    {email && <label>Email <input name="email" type="email" autoComplete="email" maxLength={254} required /></label>}
    {password && <label>Password <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? undefined : 12} required /></label>}
    {mode === 'reset' && <label>Confirm password <input name="confirm_password" type="password" autoComplete="new-password" minLength={12} required /></label>}
    {['register', 'reset'].includes(mode) && <p>Use at least 12 characters.</p>}
    <button disabled={pending}>{pending ? 'Please wait…' : labels[mode]}</button>
    {state.message && <p role={state.ok ? 'status' : 'alert'}>{state.message}</p>}
  </form>;
}
