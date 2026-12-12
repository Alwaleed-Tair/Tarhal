// Builds the GitHub Pages demo into dist-pages/: the React app with the API routes running in the browser
// (tarhal-admin-vscode/pages-demo). Run: npm run build:pages   (PAGES_BASE=/Tarhal/ by default)
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, writeFileSync } from 'node:fs';

const app = 'tarhal-admin-vscode';
const out = 'dist-pages';
const run = (cmd, cwd = '.') => execSync(cmd, { stdio: 'inherit', cwd });

if (!existsSync('node_modules')) run('npm ci --no-audit --no-fund');
if (!existsSync(`${app}/node_modules`)) run('npm ci --no-audit --no-fund', app);
run('npx vite build --config pages-demo/vite.config.ts', app);
// GitHub Pages has no rewrites: a deep link like /Tarhal/hotels gets 404.html, which is the app itself.
copyFileSync(`${out}/index.html`, `${out}/404.html`);
// Serve files as they are (no Jekyll processing).
writeFileSync(`${out}/.nojekyll`, '');
console.log(`GitHub Pages demo built into ${out}/`);
