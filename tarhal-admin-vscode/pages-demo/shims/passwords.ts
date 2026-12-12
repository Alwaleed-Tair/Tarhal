/**
 * lib/passwords.ts for the browser demo (no node:crypto there): salted SHA-512 through Web Crypto.
 * The "scrypt$" prefix is kept only so the login route treats these hashes as already upgraded.
 */
export function validNewPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 12 && value.length <= 128;
}

const hex = (bytes: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

export async function digest(salt: string, password: string) {
  return hex(await crypto.subtle.digest('SHA-512', new TextEncoder().encode(`${salt}:${password}`)));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return `scrypt$${salt}$${await digest(salt, password)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored.startsWith('scrypt$')) return password === stored;
  const [, salt, hash] = stored.split('$');
  return !!salt && !!hash && (await digest(salt, password)) === hash;
}
