/** lib/password-reset.ts for the browser demo: recovery needs the support team, so it answers "unavailable" (503). */
type ResetPayload = { sub: string; exp: number; version: string };

export function resetSecret(): string { throw new Error('Password recovery is not available in the demo'); }
export const passwordVersion = (): string => '';
export const issueResetToken = (): string => { throw new Error('Password recovery is not available in the demo'); };
export const readResetToken = (): ResetPayload | null => null;
export const matchesPassword = (): boolean => false;
