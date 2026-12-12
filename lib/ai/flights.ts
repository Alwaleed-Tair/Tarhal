import { tool } from 'ai';
import { z } from 'zod';

export type FlightCard = {
  id: string; flightNumber: string; from: string; to: string;
  airline: string; departureTime: string; arrivalTime: string; lowestPrice: number; availableSeats: number;
};

// Same Riyadh day (UTC+3) and free-seat rule as /api/flights/search: holds that ran out count as free.
// (It used the UTC day, so a 01:00 Riyadh flight showed under the day before.)
export async function findFlights(from: string, to: string, date: string): Promise<FlightCard[]> {
  // Loaded lazily so the chat still works when the database client is unavailable.
  const { prisma } = await import('../prisma.ts');
  const { releaseExpiredHolds } = await import('../seats.ts');
  await releaseExpiredHolds(prisma);
  const start = new Date(`${date}T00:00:00.000+03:00`);
  const flights = await prisma.flight.findMany({
    where: {
      from: from.toUpperCase(), to: to.toUpperCase(),
      departureTime: { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) },
    },
    // Economy seats: the booking page opens in economy, so the card shows the same seat count and lowest fare.
    include: { airline: true, seats: { where: { status: 'AVAILABLE', ticketClass: 'ECONOMY' } } },
    orderBy: { departureTime: 'asc' },
    take: 5,
  });
  return flights.map((f) => {
    const base = Number(f.basePrice);
    const prices = f.seats.map((s) => base * Number(s.priceMultiplier));
    return {
      id: f.id, flightNumber: f.flightNumber, from: f.from, to: f.to, airline: f.airline?.name ?? '',
      departureTime: f.departureTime.toISOString(), arrivalTime: f.arrivalTime.toISOString(),
      // Exact SAR, like the booking pages (it was rounded to whole riyals).
      lowestPrice: Math.round((prices.length ? Math.min(...prices) : base) * 100) / 100, availableSeats: f.seats.length,
    };
  });
}

// Riyadh local time for the model (UTC+3, no DST). The ISO UTC string made it quote 04:00 for a 07:00 flight.
const riyadhTime = (iso: string) => new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' (Riyadh time)';

// Tool the model can call. Cards are collected so the route can return them next to the text.
export function flightTool(cards: FlightCard[]) {
  return {
    searchFlights: tool({
      description: 'Search real Tarhal flights for a route on one date. Use 3-letter IATA airport codes.',
      inputSchema: z.object({
        from: z.string().regex(/^[A-Za-z]{3}$/).describe('Origin IATA code, e.g. RUH'),
        to: z.string().regex(/^[A-Za-z]{3}$/).describe('Destination IATA code, e.g. JED'),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Departure date YYYY-MM-DD'),
      }),
      execute: async ({ from, to, date }) => {
        if (Number.isNaN(new Date(date).getTime())) return { error: 'Invalid date' };
        // Today in Riyadh (UTC+3): between midnight and 03:00 the UTC date is still yesterday.
        if (date < new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)) return { error: 'Cannot search past dates' };
        try {
          const found = await findFlights(from, to, date);
          cards.push(...found);
          return { count: found.length, flights: found.map((f) => ({ flightNumber: f.flightNumber, airline: f.airline, departs: riyadhTime(f.departureTime), arrives: riyadhTime(f.arrivalTime), lowestPriceSAR: f.lowestPrice, seatsLeft: f.availableSeats })) };
        } catch (e) { console.error('[ai] searchFlights failed:', e instanceof Error ? e.message.split('\n').pop() : e); return { error: 'Flight search is unavailable right now' }; }
      },
    }),
  };
}
