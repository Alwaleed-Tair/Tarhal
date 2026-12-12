// Netlify / Vercel build (netlify.toml or the Vercel build command -> npm run build:netlify).
//
//  1. Database URL: DATABASE_URL if set, otherwise NETLIFY_DB_URL (Netlify Database).
//  2. prisma generate.
//  3. prisma migrate deploy: applies new migrations before the new code goes live (no-op when up to date).
//  4. Seed ONLY an empty database, and only when SEED_ADMIN_PASSWORD and SEED_TRAVELER_PASSWORD are set
//     (first deploy of a new site). A database that already has users is never seeded.
//  5. Build the React frontend into public/_site, then next build.
import { execSync } from 'node:child_process';

const run = (cmd) => execSync(cmd, { stdio: 'inherit', env: process.env });
if (!process.env.DATABASE_URL && process.env.NETLIFY_DB_URL) process.env.DATABASE_URL = process.env.NETLIFY_DB_URL;
// Vercel + Neon: migrations and the seed use the direct (unpooled) connection; the app keeps the pooled one.
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
const hasDb = Boolean(process.env.DATABASE_URL);

run('npx prisma generate');

if (hasDb) {
  run('npx prisma migrate deploy');
  if (process.env.SEED_ADMIN_PASSWORD && process.env.SEED_TRAVELER_PASSWORD) {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    const users = await prisma.user.count().finally(() => prisma.$disconnect());
    if (users === 0) {
      console.log('Empty database: seeding demo data (prisma/seed.ts).');
      run('npx tsx prisma/seed.ts');
    } else {
      console.log(`Database already has ${users} user(s): not seeding.`);
    }
  }
} else {
  console.warn('No DATABASE_URL or NETLIFY_DB_URL: skipping migrations. The API will not work without a database.');
}

run('npm run build:frontend');
run('npx next build');
