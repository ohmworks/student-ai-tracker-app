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

/** Rules for new passwords: 10 to 64 characters with a letter, a number and a symbol. Also used as the form's pattern. */
export const passwordRule = '(?=.*[A-Za-z])(?=.*[0-9])(?=.*[^A-Za-z0-9\\s]).{10,64}';
export const passwordHint = 'Use at least 10 characters with a letter, a number and a symbol';

export function passwordProblem(value: unknown, username?: string) {
  if (typeof value === 'string' && [...value].length > 64) return 'Use at most 64 characters.';
  if (typeof value !== 'string' || !new RegExp('^' + passwordRule + '$', 'u').test(value)) return passwordHint + '.';
  // Supabase hashes at most 72 bytes, and characters outside plain English letters take more than one.
  if (new TextEncoder().encode(value).length > 72) return 'That password is too long. Use fewer accented letters or emoji.';
  const lower = value.toLowerCase();
  const guessable = ['password', 'qwerty', '12345', 'letmein', 'welcome', 'admin'].some(word => lower.includes(word));
  if (guessable || (username && lower.includes(username))) return 'That password is easy to guess. Avoid common words and your username.';
  return null;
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
