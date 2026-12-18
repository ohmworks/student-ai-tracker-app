export function safeReturn(value: unknown) {
  if (typeof value !== 'string' || value.length > 1500 || !/^\/app(?:\/|\?|$)/.test(value) || /[\\\x00-\x20]|%/i.test(value.split('?')[0])) return '/app';
  const url = new URL(value, 'https://tracker.invalid');
  return url.origin === 'https://tracker.invalid' && /^\/app(?:\/|$)/.test(url.pathname)
    ? url.pathname + url.search : '/app';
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
