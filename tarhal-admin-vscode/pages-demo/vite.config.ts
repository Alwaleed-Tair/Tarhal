/**
 * Build of the GitHub Pages demo (npm run build:pages at the repository root; see README.md here).
 * It is the normal frontend build (../vite.config.ts) plus three things, all done at build time:
 *  1. the real API routes of app/api run in the browser: imports of Prisma, next/server, sessions and passwords
 *     made by server files are pointed at the browser versions in this folder;
 *  2. src/services/api.ts gets the demo adapter (adapter.ts), so the app's requests reach those routes;
 *  3. the site lives under /Tarhal/ on GitHub Pages, so the router and the public file paths get that prefix.
 * The app's source files are not changed.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeConfig, type Plugin } from 'vite';
import app from '../vite.config.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '..');
const repo = path.resolve(frontend, '..');
/** The repository's Pages address: https://<owner>.github.io/Tarhal/ */
const base = (process.env.PAGES_BASE ?? '/Tarhal/').replace(/\/?$/, '/');

const PACKAGES: Record<string, string> = {
  '@prisma/client': 'shims/prisma-client.ts',
  'next/server': 'shims/next-server.ts', 'next/server.js': 'shims/next-server.ts',
  'next/headers': 'shims/next-headers.ts', 'next/headers.js': 'shims/next-headers.ts',
  ai: 'shims/ai.ts',
};
const SERVER_FILES: Record<string, string> = {
  'lib/prisma': 'db.ts',
  'lib/session-token': 'shims/session-token.ts',
  'lib/passwords': 'shims/passwords.ts',
  'lib/password-reset': 'shims/password-reset.ts',
};

const inside = (file: string, dir: string) => file.startsWith(dir + path.sep);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "/images/...", "/tarhal-logo.png"... in the app's code: every top-level entry of public/.
const publicDir = path.join(frontend, 'public');
const publicNames = readdirSync(publicDir).map((name) => (statSync(path.join(publicDir, name)).isDirectory() ? `${escape(name)}/` : `${escape(name)}(?=[\`'"?#])`));
const publicPath = new RegExp(`(["'\`])/(${publicNames.join('|')})`, 'g');

function pagesDemo(): Plugin {
  const apiFile = path.join(frontend, 'src', 'services', 'api.ts');
  const appFile = path.join(frontend, 'src', 'App.tsx');
  return {
    name: 'tarhal-pages-demo',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer) return null;
      const from = importer.split('?')[0];
      if (!inside(from, path.join(repo, 'app')) && !inside(from, path.join(repo, 'lib')) && !inside(from, here)) return null;
      if (PACKAGES[source]) return path.join(here, PACKAGES[source]);
      if (source.startsWith('.')) {
        const file = path.relative(repo, path.resolve(path.dirname(from), source)).replace(/\.ts$/, '').split(path.sep).join('/');
        if (SERVER_FILES[file]) return path.join(here, SERVER_FILES[file]);
      }
      return null;
    },
    transform(code, id) {
      const file = id.split('?')[0];
      if (!inside(file, path.join(frontend, 'src')) || !/\.(ts|tsx)$/.test(file)) return null;
      let out = code.replace(publicPath, `$1${base}$2`);
      if (file === apiFile) {
        const adapter = path.relative(path.dirname(file), path.join(here, 'adapter.ts')).split(path.sep).join('/');
        out += `\nimport { AxiosError as __DemoAxiosError } from 'axios';\nimport { createDemoAdapter as __createDemoAdapter } from '${adapter}';\napi.defaults.adapter = __createDemoAdapter(__DemoAxiosError);\n`;
      }
      if (file === appFile) {
        if (!out.includes('<WouterRouter>')) throw new Error('pages-demo: <WouterRouter> not found in src/App.tsx; update pages-demo/vite.config.ts');
        out = out.replace('<WouterRouter>', `<WouterRouter base=${JSON.stringify(base.replace(/\/$/, ''))}>`);
      }
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default mergeConfig(app, {
  base,
  plugins: [pagesDemo()],
  // The app calls /api; the adapter answers in the browser, nothing goes to a server.
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') },
  build: { outDir: path.join(repo, 'dist-pages'), emptyOutDir: true },
  server: { fs: { allow: [repo] } },
});
