import { getCurrentUser } from '../../../lib/auth.ts';
import { NextResponse } from 'next/server.js';
import { prisma } from '../../../lib/prisma';
import { groupError, MAX_TRAVELERS, passengerType, seatOrder, travelerFare } from '../../../lib/passengers.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLASSES = ['ECONOMY', 'BUSINESS', 'FIRST'] as const;
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v);
type TravelerInput = { seatId?: string; fullName: string; passportNumber: string; dateOfBirth: string };

/** Reason the travelers list is unusable, or null. seatId is optional: travelers without one get a free seat. */
function travelersError(travelers: unknown): string | null {
  if (!Array.isArray(travelers) || travelers.length === 0) return 'Missing required booking fields';
  if (travelers.length > MAX_TRAVELERS) return `A booking can have at most ${MAX_TRAVELERS} travelers`;
  for (const t of travelers) {
    if (!t || typeof t !== 'object' || !t.fullName || !t.passportNumber || !t.dateOfBirth) {
      return 'Missing traveler details (fullName, passportNumber, dateOfBirth are required)';
    }
    if ((t.seatId !== undefined && t.seatId !== null && (typeof t.seatId !== 'string' || !t.seatId || t.seatId.length > 64)) || !text(t.fullName, 100) || !text(t.passportNumber, 20)) return 'Traveler details are not valid';
    const dob = new Date(t.dateOfBirth);
    if (typeof t.dateOfBirth !== 'string' || !DAY.test(t.dateOfBirth) || Number.isNaN(dob.getTime()) || dob > new Date() || dob.getUTCFullYear() < 1900) {
      return 'dateOfBirth must be a past date (YYYY-MM-DD)';
    }
  }
  const seatIds = travelers.map((t) => t.seatId).filter(Boolean);
  if (new Set(seatIds).size !== seatIds.length) return 'Each traveler needs a different seat';
  return null;
}

class BookingFail extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/**
 * POST /api/bookings { flightId, ticketClass?, travelers: [{ seatId?, fullName, passportNumber, dateOfBirth }] }
 * Up to 10 travelers. Each traveler's age group comes from the date of birth on the day of departure:
 * adult 12+, child 2-11 (75% of the seat fare), infant under 2 (on an adult's lap, no seat, 10% of the base price).
 * At least one adult, and no more infants than adults. Choosing seats is optional: a traveler without seatId
 * gets the first free seats of ticketClass (default: the class of the chosen seats, else ECONOMY).
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Login required' }, { status: 401 });
    const userId = user.id;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Send a valid JSON object' }, { status: 400 });
    const { flightId, travelers } = body;

    if (!flightId || typeof flightId !== 'string') {
      return NextResponse.json({ error: "Missing required booking fields" }, { status: 400 });
    }
    if (body.ticketClass !== undefined && !CLASSES.includes(body.ticketClass)) return NextResponse.json({ error: 'ticketClass must be ECONOMY, BUSINESS or FIRST' }, { status: 400 });
    const invalid = travelersError(travelers);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
    const list = travelers as TravelerInput[];
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const flight = await tx.flight.findUnique({ where: { id: flightId } });
      if (!flight) throw new BookingFail(404, 'Flight not found');
      if (flight.departureTime <= now) throw new BookingFail(409, 'This flight has already left');

      // Age groups on the Riyadh day of departure.
      const departureDay = new Date(flight.departureTime.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const types = list.map((t) => passengerType(t.dateOfBirth, departureDay));
      const group = groupError(types);
      if (group) throw new BookingFail(400, group);
      if (list.some((t, i) => types[i] === 'INFANT' && t.seatId)) throw new BookingFail(400, 'Infants (under 2) sit on an adult\'s lap and do not take a seat');

      const chosenIds = list.flatMap((t) => (t.seatId ? [t.seatId] : []));
      const chosen = await tx.seat.findMany({ where: { id: { in: chosenIds } } });
      if (chosen.length !== chosenIds.length) throw new BookingFail(404, 'One or more seats do not exist');
      if (!chosen.every((s) => s.flightId === flightId)) throw new BookingFail(400, 'One or more seats do not belong to the requested flight');

      // Free seat = available, a hold that ran out, or held by this traveler.
      const free = { OR: [{ status: 'AVAILABLE' as const }, { status: 'HELD' as const, heldUntil: { lt: now } }, { status: 'HELD' as const, heldByUserId: userId }] };
      const need = list.filter((t, i) => types[i] !== 'INFANT' && !t.seatId).length;
      const ticketClass = body.ticketClass ?? chosen[0]?.ticketClass ?? 'ECONOMY';
      const extra = need === 0 ? [] : (await tx.seat.findMany({ where: { flightId, ticketClass, id: { notIn: chosenIds }, ...free } }))
        .sort((a, b) => seatOrder(a.seatCode, b.seatCode)).slice(0, need);
      if (extra.length < need) throw new BookingFail(409, 'Not enough free seats in this class for every traveler');

      const seatOf = new Map(chosen.map((s) => [s.id, s]));
      let next = 0;
      const rows = list.map((t, i) => {
        const type = types[i];
        const seat = type === 'INFANT' ? null : t.seatId ? seatOf.get(t.seatId)! : extra[next++];
        return { t, type, seat };
      });

      // Lock every seat at once: only free seats can be booked (two travelers racing for a seat: one gets 409).
      const seatIds = rows.flatMap((r) => (r.seat ? [r.seat.id] : []));
      const locked = await tx.seat.updateMany({ where: { id: { in: seatIds }, ...free }, data: { status: 'BOOKED', heldUntil: null, heldByUserId: null } });
      if (locked.count !== seatIds.length) throw new BookingFail(409, 'One or more seats are unavailable or held by another user');

      const base = Number(flight.basePrice);
      const total = Math.round(rows.reduce((sum, r) => sum + travelerFare(r.type, base, r.seat ? Number(r.seat.priceMultiplier) : null), 0) * 100) / 100;
      return tx.booking.create({
        data: {
          userId, flightId, basePrice: flight.basePrice, totalPrice: total,
          travelers: {
            create: rows.map(({ t, type, seat }) => ({
              seatId: seat?.id ?? null, passengerType: type,
              fullName: t.fullName.trim(), passportNumber: t.passportNumber.trim().toUpperCase(), dateOfBirth: new Date(t.dateOfBirth),
            })),
          },
        },
        include: { travelers: { include: { seat: { select: { id: true, seatCode: true, ticketClass: true, priceMultiplier: true } } } } },
      });
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });

  } catch (error) {
    if (error instanceof BookingFail) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Failed to process booking" }, { status: 500 });
  }
}

export async function GET() {
  try {
    // My bookings: always the logged-in user's own bookings (any userId in the URL is ignored).
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Login required" }, { status: 401 });

    const bookings = await prisma.booking.findMany({
      where: { userId: user.id },
      // A seat of a cancelled booking may be held by someone else now, so only the seat's own details are sent.
      include: { flight: { include: { airline: true } }, travelers: { include: { seat: { select: { id: true, seatCode: true, ticketClass: true, priceMultiplier: true } } } } },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ success: true, data: bookings }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 });
  }
}
