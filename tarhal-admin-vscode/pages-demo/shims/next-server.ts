/** The parts of next/server the API routes use, for running them in the browser (GitHub Pages demo). */
import { jar } from './cookies.ts';

type CookieOptions = { maxAge?: number };

export class NextResponse extends Response {
  readonly cookies = {
    set: (name: string, value: string, options?: CookieOptions) => jar.set(name, value, options?.maxAge),
    get: (name: string) => { const value = jar.get(name); return value === undefined ? undefined : { name, value }; },
    delete: (name: string) => jar.delete(name),
  };

  static json(body: unknown, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    return new NextResponse(JSON.stringify(body), { ...init, headers });
  }
}

export class NextRequest extends Request {
  get cookies() {
    return { get: (name: string) => { const value = jar.get(name); return value === undefined ? undefined : { name, value }; } };
  }
  get nextUrl() { return new URL(this.url); }
}
