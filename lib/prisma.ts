import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// DATABASE_URL (Neon, local Postgres, ...) wins. On a Netlify site that uses Netlify Database instead,
// Netlify provides the connection string as NETLIFY_DB_URL, so fall back to it.
const datasourceUrl = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL || undefined;

export const prisma = globalForPrisma.prisma ?? new PrismaClient(datasourceUrl ? { datasourceUrl } : undefined);

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
