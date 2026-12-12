/**
 * The API of the GitHub Pages demo: the real route handlers of app/api, called in the browser with the in-memory
 * database (db.ts) in place of PostgreSQL. Only the AI routes are replaced (chat.ts): they need a server-side key.
 */
import { NextRequest, NextResponse } from './shims/next-server.ts';
import { persist } from './db.ts';
import { aiNotAvailable, demoChat } from './chat.ts';
import * as flightsSearch from '../../app/api/flights/search/route.ts';
import * as flight from '../../app/api/flights/[id]/route.ts';
import * as flightHold from '../../app/api/flights/[id]/hold/route.ts';
import * as hotels from '../../app/api/hotels/route.ts';
import * as cars from '../../app/api/cars/route.ts';
import * as bookings from '../../app/api/bookings/route.ts';
import * as booking from '../../app/api/bookings/[id]/route.ts';
import * as bookingCancel from '../../app/api/bookings/[id]/cancel/route.ts';
import * as hotelBookings from '../../app/api/hotel-bookings/route.ts';
import * as hotelBooking from '../../app/api/hotel-bookings/[id]/route.ts';
import * as hotelBookingCancel from '../../app/api/hotel-bookings/[id]/cancel/route.ts';
import * as carRentals from '../../app/api/car-rentals/route.ts';
import * as carRental from '../../app/api/car-rentals/[id]/route.ts';
import * as carRentalCancel from '../../app/api/car-rentals/[id]/cancel/route.ts';
import * as payments from '../../app/api/payments/route.ts';
import * as profile from '../../app/api/profile/route.ts';
import * as login from '../../app/api/auth/login/route.ts';
import * as logout from '../../app/api/auth/logout/route.ts';
import * as me from '../../app/api/auth/me/route.ts';
import * as register from '../../app/api/auth/register/route.ts';
import * as forgotPassword from '../../app/api/auth/forgot-password/route.ts';
import * as resetPassword from '../../app/api/auth/reset-password/route.ts';
import * as admin from '../../app/api/admin/[...slug]/route.ts';

type Handler = (request: NextRequest, context: { params: Promise<Record<string, string | string[]>> }) => Response | Promise<Response>;
type Module = Partial<Record<string, Handler>>;

/** Path patterns as in app/api: ":id" is one segment, "*slug" the rest of the path. First match wins. */
const ROUTES: [string, Module][] = [
  ['/flights/search', flightsSearch], ['/flights/:id/hold', flightHold], ['/flights/:id', flight],
  ['/hotels', hotels], ['/cars', cars],
  ['/bookings', bookings], ['/bookings/:id/cancel', bookingCancel], ['/bookings/:id', booking],
  ['/hotel-bookings', hotelBookings], ['/hotel-bookings/:id/cancel', hotelBookingCancel], ['/hotel-bookings/:id', hotelBooking],
  ['/car-rentals', carRentals], ['/car-rentals/:id/cancel', carRentalCancel], ['/car-rentals/:id', carRental],
  ['/payments', payments], ['/profile', profile],
  ['/auth/login', login], ['/auth/logout', logout], ['/auth/me', me], ['/auth/register', register],
  ['/auth/forgot-password', forgotPassword], ['/auth/reset-password', resetPassword],
  ['/admin/*slug', admin as unknown as Module],
  ['/ai/chat', { POST: demoChat as unknown as Handler }],
  ['/ai/guide', { POST: aiNotAvailable }], ['/ai/itinerary', { POST: aiNotAvailable }],
];

function match(pattern: string, path: string): Record<string, string | string[]> | null {
  const want = pattern.split('/').filter(Boolean), got = path.split('/').filter(Boolean).map(decodeURIComponent);
  const params: Record<string, string | string[]> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith('*')) { if (i >= got.length) return null; params[want[i].slice(1)] = got.slice(i); return params; }
    if (i >= got.length) return null;
    if (want[i].startsWith(':')) params[want[i].slice(1)] = got[i];
    else if (want[i] !== got[i]) return null;
  }
  return want.length === got.length ? params : null;
}

/** Runs one API request. `path` is the part after /api, e.g. "/flights/search". */
export async function dispatch(method: string, path: string, url: URL, headers: Record<string, string>, body: BodyInit | null | undefined): Promise<Response> {
  for (const [pattern, module] of ROUTES) {
    const params = match(pattern, path);
    if (!params) continue;
    const handler = module[method];
    if (!handler) return NextResponse.json({ success: false, error: 'Method not allowed' }, { status: 405 });
    const request = new NextRequest(url.href, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : body ?? undefined });
    try {
      return await handler(request, { params: Promise.resolve(params) });
    } finally {
      persist();
    }
  }
  return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
}
