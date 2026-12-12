/** next/headers cookies() for the browser demo: reads the session saved by ./cookies.ts. */
import { jar } from './cookies.ts';

export async function cookies() {
  return {
    get: (name: string) => { const value = jar.get(name); return value === undefined ? undefined : { name, value }; },
    set: (name: string, value: string, options?: { maxAge?: number }) => jar.set(name, value, options?.maxAge),
    delete: (name: string) => jar.delete(name),
  };
}
