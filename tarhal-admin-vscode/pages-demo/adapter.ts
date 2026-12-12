/**
 * axios adapter for the GitHub Pages demo: instead of the network, each request of the app's `api` client goes to the
 * API routes running in the browser (backend.ts). The build (vite.config.ts) installs it on src/services/api.ts;
 * the app's own code is unchanged.
 */
import type { AxiosAdapter, AxiosError as AxiosErrorType, AxiosResponse, InternalAxiosRequestConfig } from 'axios';

type AxiosErrorClass = new (message?: string, code?: string, config?: InternalAxiosRequestConfig, request?: unknown, response?: AxiosResponse) => AxiosErrorType;

// A few server modules read process.env; the browser has none.
(globalThis as { process?: unknown }).process ??= { env: { NODE_ENV: 'production' } };

function target(config: InternalAxiosRequestConfig): URL {
  const raw = config.url ?? '';
  const joined = /^[a-z]+:\/\//i.test(raw) ? raw : `${(config.baseURL ?? '').replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`;
  const url = new URL(joined, window.location.origin);
  for (const [key, value] of Object.entries((config.params ?? {}) as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, v instanceof Date ? v.toISOString() : String(v));
  }
  return url;
}

export function createDemoAdapter(AxiosError: AxiosErrorClass): AxiosAdapter {
  let queue: Promise<unknown> = Promise.resolve();

  async function handle(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
    const { dispatch } = await import('./backend.ts');
    const url = target(config);
    const path = url.pathname.replace(/^.*?\/api(?=\/|$)/, '') || '/';
    const method = (config.method ?? 'get').toUpperCase();
    const headers = Object.fromEntries(Object.entries(config.headers?.toJSON?.() ?? {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
    const response = await dispatch(method, path, url, headers, config.data as BodyInit | undefined);
    const text = await response.text();
    let data: unknown = text;
    try { data = text ? JSON.parse(text) : ''; } catch { /* not JSON */ }
    const result: AxiosResponse = {
      data, status: response.status, statusText: response.statusText || String(response.status),
      headers: Object.fromEntries(response.headers.entries()), config, request: {},
    };
    const ok = config.validateStatus ? config.validateStatus(result.status) : result.status >= 200 && result.status < 300;
    if (ok) return result;
    throw new AxiosError(`Request failed with status code ${result.status}`, result.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST', config, {}, result);
  }

  // One request at a time, like a database transaction per request: no two writes interleave.
  return (config) => {
    const run = queue.then(() => handle(config));
    queue = run.catch(() => undefined);
    return run;
  };
}
