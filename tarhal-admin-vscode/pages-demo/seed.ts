/**
 * The sample data of prisma/seed.ts, built in the browser: the same hotels and cars (prisma/seeds/*.json), airlines,
 * users and 20 flights with 40 seats each, starting 10 days after the visitor's first visit.
 * Passwords are stored as hashes (see shims/passwords.ts); the plain ones are only in the team's docs.
 */
import hotels from '../../prisma/seeds/hotels.json';
import cars from '../../prisma/seeds/cars.json';

type Row = Record<string, unknown>;

const ADMIN_PASSWORD = 'scrypt$df42e05fe39759d2e6d4ae3f6331f362$5c294c440cd73cc516ca707042b999c2dfa98882142940dad5a2b7c3635dc6d93a1e93f54197afcd23abdd2256bdf87e94a3da5615fd3a8b584b6c459f3ef99f';
const TRAVELER_PASSWORD = 'scrypt$3cb3d4319078350d7551dd273e819c7c$0dfa008cca82ad12a7c8fe6d9ab9b7b2a5eeed6ba66f6853b2fb357f71c7db6ebd9ba394de2af8f4b03b766c9ec951b4fc8d00448344201ab8fe4da2c3f63289';

/** Photos in the seed are site paths ("/images/..."); on GitHub Pages the site lives under BASE_URL. */
const photo = (url: unknown) => (typeof url === 'string' && url.startsWith('/') ? `${import.meta.env.BASE_URL}${url.slice(1)}` : url ?? null);

/** Small fixed random sequence, so every visitor sees the same prices. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedTables(now: Date): Record<string, Row[]> {
  const stamp = () => ({ createdAt: new Date(now), updatedAt: new Date(now) });
  const id = () => crypto.randomUUID();

  const hotelRows = (hotels as Row[]).map((h) => ({ address: null, ...h, imageUrl: photo(h.imageUrl), ...stamp() }));
  const carRows = (cars as Row[]).map((c) => ({ transmission: 'AUTOMATIC', insurancePricePerDay: 0, isAvailable: true, ...c, imageUrl: photo(c.imageUrl), ...stamp() }));

  const airlines = [
    { name: 'Saudia', nameAr: 'السعودية', iataCode: 'SV', logoUrl: 'https://upload.wikimedia.org/wikipedia/en/thumb/e/e0/Saudia_logo.svg/300px-Saudia_logo.svg.png' },
    { name: 'Qatar Airways', nameAr: 'الخطوط القطرية', iataCode: 'QR', logoUrl: 'https://upload.wikimedia.org/wikipedia/en/thumb/9/9b/Qatar_Airways_Logo.svg/300px-Qatar_Airways_Logo.svg.png' },
    { name: 'Emirates', nameAr: 'طيران الإمارات', iataCode: 'EK', logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d0/Emirates_logo.svg/300px-Emirates_logo.svg.png' },
    { name: 'flynas', nameAr: 'طيران ناس', iataCode: 'XY', logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/90/Flynas_logo.svg/300px-Flynas_logo.svg.png' },
    { name: 'flyadeal', nameAr: 'طيران أديل', iataCode: 'F3', logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/69/Flyadeal_Logo.svg/300px-Flyadeal_Logo.svg.png' },
  ].map((a) => ({ id: id(), ...a, ...stamp() }));

  const users = [
    { name: 'System Admin', email: 'admin@tarhal.com', phoneNumber: '+966500000000', password: ADMIN_PASSWORD, role: 'ADMIN', dateOfBirth: new Date('1990-01-01') },
    { name: 'Test Traveler 1', email: 'traveler1@tarhal.com', phoneNumber: '+966500000001', password: TRAVELER_PASSWORD, role: 'TRAVELER', dateOfBirth: new Date('1998-05-15') },
    { name: 'Test Traveler 2', email: 'traveler2@tarhal.com', phoneNumber: '+966500000002', password: TRAVELER_PASSWORD, role: 'TRAVELER', dateOfBirth: new Date('1995-08-20') },
  ].map((u) => ({ id: id(), ...u, ...stamp() }));

  const seatPlan: { seatCode: string; ticketClass: string; priceMultiplier: number }[] = [];
  for (const s of ['1A', '1B']) seatPlan.push({ seatCode: s, ticketClass: 'FIRST', priceMultiplier: 3 });
  for (let i = 2; i <= 3; i++) for (const l of 'ABCD') seatPlan.push({ seatCode: `${i}${l}`, ticketClass: 'BUSINESS', priceMultiplier: 1.8 });
  for (let i = 4; i <= 8; i++) for (const l of 'ABCDEF') seatPlan.push({ seatCode: `${i}${l}`, ticketClass: 'ECONOMY', priceMultiplier: 1 });

  const routes = [
    { from: 'RUH', to: 'JED', duration: 1.5 }, { from: 'JED', to: 'DMM', duration: 2.0 },
    { from: 'DMM', to: 'MED', duration: 1.8 }, { from: 'MED', to: 'AHB', duration: 1.2 },
    { from: 'AHB', to: 'ULH', duration: 2.5 }, { from: 'ULH', to: 'RUH', duration: 1.5 },
  ];
  // Like the seed: 10 days from now, then every 12 hours (on the hour here, so times read well).
  const base = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
  base.setUTCMinutes(0, 0, 0);
  const price = random(2026);
  const flights: Row[] = [], seats: Row[] = [];
  for (let i = 0; i < 20; i++) {
    const route = routes[i % routes.length];
    const airline = airlines[i % airlines.length];
    const departureTime = new Date(base.getTime() + i * 12 * 60 * 60 * 1000);
    const flight = {
      id: id(), flightNumber: `${airline.iataCode}${1000 + i}`, airlineId: airline.id, from: route.from, to: route.to,
      departureTime, arrivalTime: new Date(departureTime.getTime() + route.duration * 60 * 60 * 1000),
      basePrice: Math.round((300 + price() * 200) * 100) / 100, ...stamp(),
    };
    flights.push(flight);
    for (const s of seatPlan) seats.push({ id: id(), flightId: flight.id, ...s, status: 'AVAILABLE', heldUntil: null, heldByUserId: null, ...stamp() });
  }

  return { user: users, airline: airlines, flight: flights, seat: seats, hotel: hotelRows, car: carRows, booking: [], bookingTraveler: [], hotelBooking: [], carRental: [] };
}
