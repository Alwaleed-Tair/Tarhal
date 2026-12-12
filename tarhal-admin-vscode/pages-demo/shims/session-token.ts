/**
 * lib/session-token.ts for the browser demo. Same exports. The token is not signed: everything, including the
 * "server", runs in the visitor's own browser, so there is nothing to protect it from.
 */
export const SESSION_COOKIE = 'tarhal_session';
export const SESSION_SECONDS = 60 * 60 * 24 * 7;

export const sessionSecret = () => 'github-pages-demo';

/** Short fingerprint of the stored password hash: changing the password ends older sessions, as on the server. */
function fingerprint(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}
const encode = (value: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))));
const decode = (token: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token), (c) => c.charCodeAt(0))));

export function issueSession(user: { id: string; password: string }, _secret?: string, now = Date.now()) {
  return encode({ sub: user.id, exp: Math.floor(now / 1000) + SESSION_SECONDS, version: fingerprint(user.password) });
}

export function readSession(token: string, _secret?: string, now = Date.now()): { sub: string; exp: number; version: string } | null {
  try {
    const data = decode(token);
    if (typeof data.sub !== 'string' || !data.sub || !Number.isSafeInteger(data.exp) || data.exp <= Math.floor(now / 1000) || typeof data.version !== 'string') return null;
    return data;
  } catch { return null; }
}

export const sessionMatchesPassword = (version: string, password: string) => version === fingerprint(password);

export function sessionCookieOptions() {
  return { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/', maxAge: SESSION_SECONDS };
}
