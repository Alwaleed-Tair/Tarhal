/**
 * The browser stands in for the server, so the session cookie the API would set lives in localStorage instead.
 * Only this demo build uses it (see ../README.md).
 */
const KEY = 'tarhal-demo-cookies';
type Jar = Record<string, { value: string; expires: number | null }>;

function load(): Jar {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Jar; } catch { return {}; }
}
function save(jar: Jar) {
  try { localStorage.setItem(KEY, JSON.stringify(jar)); } catch { /* storage unavailable: the session lasts for this page only */ }
}
let memory: Jar = load();

export const jar = {
  get(name: string): string | undefined {
    const entry = memory[name];
    if (!entry) return undefined;
    if (entry.expires !== null && entry.expires <= Date.now()) { this.delete(name); return undefined; }
    return entry.value;
  },
  set(name: string, value: string, maxAge?: number) {
    if (maxAge !== undefined && maxAge <= 0) { this.delete(name); return; }
    memory = { ...memory, [name]: { value, expires: maxAge === undefined ? null : Date.now() + maxAge * 1000 } };
    save(memory);
  },
  delete(name: string) {
    const { [name]: _gone, ...rest } = memory;
    memory = rest;
    save(memory);
  },
};
