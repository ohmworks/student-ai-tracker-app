export function safeReturn(value: unknown) {
  if (typeof value !== 'string' || value.length > 1500 || !/^\/app(?:\/|\?|$)/.test(value) || /[\\\x00-\x20]|%/i.test(value.split('?')[0])) return '/app';
  const url = new URL(value, 'https://tracker.invalid');
  return url.origin === 'https://tracker.invalid' && /^\/app(?:\/|$)/.test(url.pathname)
    ? url.pathname + url.search : '/app';
}

/** Matches the database rule in migration 012. It has no @, so a username never looks like an email address. */
export function parseUsername(value: unknown) {
  const name = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._]{2,29}$/.test(name) ? name : null;
}

export function appOrigin() {
  const configured = process.env.APP_URL;
  if (!configured) throw new Error('APP_URL is required');
  const url = new URL(configured);
  if (url.origin !== configured || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) {
    throw new Error('APP_URL must be an approved origin');
  }
  return configured;
}
