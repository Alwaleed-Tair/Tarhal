# GitHub Pages demo

A static copy of Tarhal that runs with no server, published at https://alwaleed-tair.github.io/Tarhal/.

GitHub Pages only serves files, so this build runs the **real API routes of `app/api`** inside the browser:

- `db.ts` replaces PostgreSQL with an in-memory database that keeps the Prisma calls the routes make. It is filled
  from the same sample data as `prisma/seed.ts` (`seed.ts`) and saved in the visitor's localStorage.
- `shims/` holds browser versions of what only exists on a server: `next/server`, `next/headers` (cookies),
  `@prisma/client` enums and errors, the session token, password hashing (Web Crypto) and password recovery (off).
- `adapter.ts` is an axios adapter: the app's requests to `/api/...` go to `backend.ts`, which calls the route handlers.
- `vite.config.ts` is the normal frontend build plus that wiring, and the `/Tarhal/` prefix for the router and the
  public images. The app's source files are not changed.

What differs from the server version:

- Each visitor has their own data, in their own browser. Nothing is shared between visitors, and the sample schedule
  starts again (10 days after the visit) after a week.
- The AI assistant has no model: the DeepSeek key cannot be kept secret on a static site. The chat still answers
  "flights from Riyadh to Jeddah", "hotels in Jeddah" or "cars in Riyadh" with cards from the data, and says it is
  the demo. The AI city guide and itinerary answer "not configured".
- Password recovery is unavailable (it needs the support team). Payments are simulated, as on the server.

Sign in with the demo accounts listed in the team's notes, or create an account.

## Build and publish

```bash
npm run build:pages          # -> dist-pages/ (PAGES_BASE=/Tarhal/ by default)
```

Publish `dist-pages/` as the `gh-pages` branch (Settings → Pages → Deploy from a branch → `gh-pages`, `/ (root)`).
