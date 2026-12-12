import { PrismaClient, SeatStatus, Role, TicketClass } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../lib/passwords.ts';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Define variables for ES Modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const prisma = new PrismaClient();

/**
 * Sample data for a full demo:
 *  - 60 hotels and 60 cars in the 10 cities of the app (prisma/seeds/*.json);
 *  - flights between 8 airports: every route every day for the next 30 days (main routes 3 times a day),
 *    plus 5 months of past flights, each with the 40-seat plan;
 *  - an admin, 2 test travelers and 40 more travelers;
 *  - past and upcoming flight bookings (with travelers and booked seats), hotel bookings and car rentals,
 *    mostly paid, some pending and some cancelled/refunded, so the admin dashboard and revenue have history.
 * Dates are relative to when the seed runs. Random choices use a fixed seed, so a run is reproducible.
 */

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const FUTURE_DAYS = 30;
const PAST_DAYS = 150;

// Small fixed-seed random generator (mulberry32).
let state = 20261212;
function rand() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
const money = (n: number) => Math.round(n * 100) / 100;

/** Midnight UTC of the Riyadh day `offset` days from now (how hotel and car days are stored, see lib/stays.ts). */
function riyadhDay(now: Date, offset: number) {
  const day = new Date(now.getTime() + 3 * HOUR + offset * DAY).toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00.000Z`);
}

const AIRPORTS: Record<string, [number, number]> = {
  RUH: [24.96, 46.70], JED: [21.68, 39.15], DMM: [26.47, 49.80], MED: [24.55, 39.70],
  AHB: [18.24, 42.66], ABT: [20.30, 41.63], TIF: [21.48, 40.54], ULH: [26.48, 38.12],
};
const MAIN = new Set(['RUH-JED', 'JED-RUH', 'RUH-DMM', 'DMM-RUH', 'JED-DMM', 'DMM-JED', 'RUH-MED', 'MED-RUH', 'JED-MED', 'MED-JED']);

function km(a: string, b: string) {
  const [la1, lo1] = AIRPORTS[a], [la2, lo2] = AIRPORTS[b], r = Math.PI / 180;
  const h = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const FIRST = ['Mohammed', 'Abdullah', 'Faisal', 'Khalid', 'Omar', 'Saud', 'Turki', 'Fahad', 'Nawaf', 'Yousef', 'Saad', 'Majed', 'Sara', 'Noura', 'Reem', 'Lama', 'Hessa', 'Maha', 'Dana', 'Lujain', 'Shahad', 'Ghada', 'Haya', 'Rana'];
const LAST = ['Alqahtani', 'Alotaibi', 'Alghamdi', 'Alzahrani', 'Alshehri', 'Aldosari', 'Alharbi', 'Almutairi', 'Alanazi', 'Alshammari', 'Alsubaie', 'Alyami', 'Alrashidi', 'Albalawi', 'Alamri'];

async function insert<T>(rows: T[], create: (data: T[]) => Promise<unknown>, size = 5000) {
  for (let i = 0; i < rows.length; i += size) await create(rows.slice(i, i + size));
}

async function main() {
  // 1. Check for Environment Passwords
  const adminPassPlain = process.env.SEED_ADMIN_PASSWORD;
  const travelerPassPlain = process.env.SEED_TRAVELER_PASSWORD;

  if (!adminPassPlain || !travelerPassPlain) {
    throw new Error("Missing SEED_ADMIN_PASSWORD or SEED_TRAVELER_PASSWORD in .env file.");
  }

  const hashedAdminPassword = await hashPassword(adminPassPlain);
  const hashedTravelerPassword = await hashPassword(travelerPassPlain);

  // 2. Read JSON fixtures for Hotels and Cars
  const hotelsPath = path.join(__dirname, 'seeds', 'hotels.json');
  const carsPath = path.join(__dirname, 'seeds', 'cars.json');
  const hotelsData = JSON.parse(fs.readFileSync(hotelsPath, 'utf-8'));
  const carsData = JSON.parse(fs.readFileSync(carsPath, 'utf-8'));

  // Safety: the seed wipes every table. Refuse when the database already holds real activity (any booking),
  // unless the caller says it is a throwaway database with SEED_FORCE=true. This keeps a stray
  // `prisma db seed` from erasing a live site's users and bookings.
  const activity = (await prisma.booking.count()) + (await prisma.hotelBooking.count()) + (await prisma.carRental.count());
  if (activity > 0 && process.env.SEED_FORCE !== 'true') {
    throw new Error(`Refusing to seed: the database already has ${activity} booking(s) and seeding deletes all data. Set SEED_FORCE=true only on a disposable database.`);
  }

  // 3. Clear ALL tables to prevent duplication (Order matters for foreign keys)
  await prisma.bookingTraveler.deleteMany();
  await prisma.hotelBooking.deleteMany();
  await prisma.carRental.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.seat.deleteMany();
  await prisma.flight.deleteMany();
  await prisma.airline.deleteMany();
  await prisma.hotel.deleteMany();
  await prisma.car.deleteMany();
  await prisma.user.deleteMany();

  const now = new Date();

  // 4. Seed Hotels and Cars from JSON files
  await prisma.hotel.createMany({ data: hotelsData });
  await prisma.car.createMany({ data: carsData });

  // 5. Seed Airlines
  const airlines = [
    { id: randomUUID(), name: 'Saudia', nameAr: 'السعودية', iataCode: 'SV', logoUrl: "https://upload.wikimedia.org/wikipedia/en/thumb/e/e0/Saudia_logo.svg/300px-Saudia_logo.svg.png" },
    { id: randomUUID(), name: 'Qatar Airways', nameAr: 'الخطوط القطرية', iataCode: 'QR', logoUrl: "https://upload.wikimedia.org/wikipedia/en/thumb/9/9b/Qatar_Airways_Logo.svg/300px-Qatar_Airways_Logo.svg.png" },
    { id: randomUUID(), name: 'Emirates', nameAr: 'طيران الإمارات', iataCode: 'EK', logoUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d0/Emirates_logo.svg/300px-Emirates_logo.svg.png" },
    { id: randomUUID(), name: 'flynas', nameAr: 'طيران ناس', iataCode: 'XY', logoUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/90/Flynas_logo.svg/300px-Flynas_logo.svg.png" },
    { id: randomUUID(), name: 'flyadeal', nameAr: 'طيران أديل', iataCode: 'F3', logoUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/69/Flyadeal_Logo.svg/300px-Flyadeal_Logo.svg.png" }
  ];
  await prisma.airline.createMany({ data: airlines });
  // Domestic routes are mostly Saudi carriers.
  const carriers = [airlines[0], airlines[0], airlines[3], airlines[4], airlines[0], airlines[3], airlines[4], airlines[1], airlines[2]];

  // 6. Seed Users (1 Admin + 2 test Travelers + 40 travelers) with the passwords from the environment
  const users = [
    { id: randomUUID(), name: 'System Admin', email: 'admin@tarhal.com', phoneNumber: '+966500000000', password: hashedAdminPassword, role: Role.ADMIN, dateOfBirth: new Date("1990-01-01"), createdAt: new Date(now.getTime() - 200 * DAY) },
    { id: randomUUID(), name: 'Test Traveler 1', email: 'traveler1@tarhal.com', phoneNumber: '+966500000001', password: hashedTravelerPassword, role: Role.TRAVELER, dateOfBirth: new Date("1998-05-15"), createdAt: new Date(now.getTime() - 190 * DAY) },
    { id: randomUUID(), name: 'Test Traveler 2', email: 'traveler2@tarhal.com', phoneNumber: '+966500000002', password: hashedTravelerPassword, role: Role.TRAVELER, dateOfBirth: new Date("1995-08-20"), createdAt: new Date(now.getTime() - 185 * DAY) },
  ];
  for (let i = 0; i < 40; i++) {
    const first = FIRST[i % FIRST.length], last = LAST[(i * 7) % LAST.length];
    users.push({
      id: randomUUID(), name: `${first} ${last}`, email: `${first}.${last}${i + 1}@example.com`.toLowerCase(),
      phoneNumber: `+9665${String(10000000 + i * 104729).slice(-8)}`, password: hashedTravelerPassword, role: Role.TRAVELER,
      dateOfBirth: new Date(`${int(1970, 2003)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`),
      createdAt: new Date(now.getTime() - int(5, 180) * DAY),
    });
  }
  await prisma.user.createMany({ data: users });
  const travelers = users.filter((u) => u.role === Role.TRAVELER);
  const traveler1 = users[1];

  // 7. Flights, each with the 40-seat plan
  const seatPlan: { seatCode: string; ticketClass: TicketClass; priceMultiplier: number }[] = [];
  ['1A', '1B'].forEach(s => seatPlan.push({ seatCode: s, ticketClass: TicketClass.FIRST, priceMultiplier: 3.0 }));
  for (let i = 2; i <= 3; i++) ['A', 'B', 'C', 'D'].forEach(l => seatPlan.push({ seatCode: `${i}${l}`, ticketClass: TicketClass.BUSINESS, priceMultiplier: 1.8 }));
  for (let i = 4; i <= 8; i++) ['A', 'B', 'C', 'D', 'E', 'F'].forEach(l => seatPlan.push({ seatCode: `${i}${l}`, ticketClass: TicketClass.ECONOMY, priceMultiplier: 1.0 }));

  type FlightRow = { id: string; flightNumber: string; airlineId: string; from: string; to: string; departureTime: Date; arrivalTime: Date; basePrice: number; createdAt: Date };
  type SeatRow = { id: string; flightId: string; seatCode: string; ticketClass: TicketClass; priceMultiplier: number; status: SeatStatus };
  const flights: FlightRow[] = [], seatsByFlight = new Map<string, SeatRow[]>();
  const numbers = new Map<string, number>();
  const codes = Object.keys(AIRPORTS);
  const routes = codes.flatMap((a) => codes.filter((b) => b !== a).map((b) => [a, b] as const));

  function addFlight(from: string, to: string, departureTime: Date, slot: number) {
    const distance = km(from, to);
    const airline = carriers[(codes.indexOf(from) * 3 + codes.indexOf(to) + slot) % carriers.length];
    const number = (numbers.get(airline.iataCode) ?? 1000) + 1;
    numbers.set(airline.iataCode, number);
    const minutes = Math.round((35 + distance / 12.5) / 5) * 5;
    const flight: FlightRow = {
      id: randomUUID(), flightNumber: `${airline.iataCode}${number}`, airlineId: airline.id, from, to, departureTime,
      arrivalTime: new Date(departureTime.getTime() + minutes * 60 * 1000),
      basePrice: money(160 + distance * 0.42 + rand() * 120), createdAt: new Date(Math.min(departureTime.getTime() - 40 * DAY, now.getTime())),
    };
    flights.push(flight);
    seatsByFlight.set(flight.id, seatPlan.map((s) => ({ id: randomUUID(), flightId: flight.id, ...s, status: SeatStatus.AVAILABLE })));
    return flight;
  }
  /** A departure at hh:mm Riyadh time on the Riyadh day `offset` days from now. */
  const at = (offset: number, hh: number, mm: number) => new Date(riyadhDay(now, offset).getTime() + (hh - 3) * HOUR + mm * 60 * 1000);
  const SLOTS: [number, number][] = [[6, 30], [9, 45], [12, 15], [15, 40], [18, 20], [21, 50]];

  // Upcoming: every route every day, main routes morning, afternoon and evening. Nothing in the next 2 hours.
  for (let d = 0; d <= FUTURE_DAYS; d++) {
    routes.forEach(([from, to], r) => {
      const times = MAIN.has(`${from}-${to}`) ? [[7, 0], [13, 30], [20, 15]] as [number, number][] : [SLOTS[(r + d) % SLOTS.length]];
      times.forEach(([hh, mm], slot) => {
        const departure = at(d, hh, mm + (r % 4) * 5);
        if (departure.getTime() > now.getTime() + 2 * HOUR) addFlight(from, to, departure, slot);
      });
    });
  }
  // History: two flights a day on the main routes.
  const main = routes.filter(([a, b]) => MAIN.has(`${a}-${b}`));
  for (let d = -PAST_DAYS; d < 0; d++) for (let k = 0; k < 2; k++) {
    const [from, to] = main[(Math.abs(d) * 2 + k) % main.length];
    addFlight(from, to, at(d, k ? 17 : 8, 10), k);
  }

  // 8. Bookings: flights (with travelers and seats), hotels and cars
  type Status = 'PAID' | 'PENDING' | 'REFUNDED';
  const bookings: Record<string, unknown>[] = [], bookingTravelers: Record<string, unknown>[] = [];
  const hotelBookings: Record<string, unknown>[] = [], carRentals: Record<string, unknown>[] = [];
  const status = (past: boolean): Status => { const x = rand(); return past ? (x < 0.9 ? 'PAID' : 'REFUNDED') : (x < 0.68 ? 'PAID' : x < 0.9 ? 'PENDING' : 'REFUNDED'); };
  const createdBefore = (start: Date, earliest: number, latest: number) => new Date(Math.min(start.getTime() - int(earliest, latest) * DAY - int(0, 20) * HOUR, now.getTime() - HOUR));

  function bookFlight(flight: FlightRow, userId: string, paymentStatus: Status) {
    const seats = seatsByFlight.get(flight.id)!.filter((s) => s.status === SeatStatus.AVAILABLE);
    const count = Math.min(int(1, 3), seats.length);
    if (!count) return;
    const start = int(0, seats.length - count);
    const chosen = seats.slice(start, start + count);
    const active = paymentStatus !== 'REFUNDED';
    if (active) chosen.forEach((s) => { s.status = SeatStatus.BOOKED; });
    const id = randomUUID();
    bookings.push({
      id, userId, flightId: flight.id, basePrice: flight.basePrice,
      totalPrice: money(chosen.reduce((sum, s) => sum + flight.basePrice * s.priceMultiplier, 0)),
      paymentStatus, isActive: active, createdAt: createdBefore(flight.departureTime, 1, 25),
    });
    chosen.forEach((s, i) => bookingTravelers.push({
      id: randomUUID(), bookingId: id, seatId: s.id,
      fullName: i === 0 && userId === traveler1.id ? 'Test Traveler 1' : `${pick(FIRST)} ${pick(LAST)}`,
      passportNumber: `${pick(['A', 'B', 'K', 'P'])}${int(1000000, 9999999)}`,
      dateOfBirth: new Date(`${int(1965, 2018)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`),
    }));
  }
  const past = flights.filter((f) => f.departureTime < now), upcoming = flights.filter((f) => f.departureTime >= now);
  for (const flight of past) for (let k = int(0, 2); k > 0; k--) bookFlight(flight, pick(travelers).id, status(true));
  for (const flight of upcoming) if (rand() < 0.16) bookFlight(flight, pick(travelers).id, status(false));
  // The test traveler has trips to show: 3 past, 2 upcoming.
  for (let i = 0; i < 3; i++) bookFlight(past[int(0, past.length - 1)], traveler1.id, 'PAID');
  bookFlight(upcoming.find((f) => f.from === 'RUH' && f.to === 'JED' && f.departureTime.getTime() > now.getTime() + 3 * DAY)!, traveler1.id, 'PAID');
  bookFlight(upcoming.find((f) => f.from === 'JED' && f.to === 'RUH' && f.departureTime.getTime() > now.getTime() + 6 * DAY)!, traveler1.id, 'PENDING');

  function bookHotel(userId: string, startOffset: number, paymentStatus: Status, hotel = pick(hotelsData) as { id: string; pricePerNight: number }) {
    const nights = int(1, 6), checkIn = riyadhDay(now, startOffset);
    hotelBookings.push({
      id: randomUUID(), userId, hotelId: hotel.id, checkIn, checkOut: new Date(checkIn.getTime() + nights * DAY), guests: int(1, 4),
      totalPrice: money(Number(hotel.pricePerNight) * nights), paymentStatus, isActive: paymentStatus !== 'REFUNDED',
      createdAt: createdBefore(checkIn, 2, 30),
    });
  }
  for (let i = 0; i < 260; i++) bookHotel(pick(travelers).id, -int(1, PAST_DAYS), status(true));
  for (let i = 0; i < 90; i++) bookHotel(pick(travelers).id, int(1, FUTURE_DAYS), status(false));
  bookHotel(traveler1.id, -int(20, 60), 'PAID');
  bookHotel(traveler1.id, int(4, 8), 'PAID', hotelsData.find((h: { city: string }) => h.city === 'Jeddah'));

  // Car rentals never overlap on the same car while active (the same rule as POST /api/car-rentals).
  const taken = new Map<string, [number, number][]>();
  function rentCar(userId: string, startOffset: number, paymentStatus: Status, cars = carsData as { id: string; pricePerDay: number; insurancePricePerDay: number; isAvailable: boolean; city: string }[]) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const car = pick(cars.filter((c) => c.isAvailable));
      const days = int(1, 7), pickupDate = riyadhDay(now, startOffset), returnDate = new Date(pickupDate.getTime() + days * DAY);
      const active = paymentStatus !== 'REFUNDED';
      const busy = taken.get(car.id) ?? [];
      if (active && busy.some(([a, b]) => a < returnDate.getTime() && b > pickupDate.getTime())) continue;
      if (active) taken.set(car.id, [...busy, [pickupDate.getTime(), returnDate.getTime()]]);
      const withInsurance = rand() < 0.45;
      carRentals.push({
        id: randomUUID(), userId, carId: car.id, pickupDate, returnDate, withInsurance,
        totalPrice: money(days * (Number(car.pricePerDay) + (withInsurance ? Number(car.insurancePricePerDay) : 0))),
        paymentStatus, isActive: active, createdAt: createdBefore(pickupDate, 1, 20),
      });
      return;
    }
  }
  for (let i = 0; i < 170; i++) rentCar(pick(travelers).id, -int(1, PAST_DAYS), status(true));
  for (let i = 0; i < 60; i++) rentCar(pick(travelers).id, int(1, FUTURE_DAYS), status(false));
  rentCar(traveler1.id, int(4, 8), 'PENDING', carsData.filter((c: { city: string }) => c.city === 'Jeddah'));

  // 9. Write everything, in foreign-key order
  await insert(flights, (data) => prisma.flight.createMany({ data }));
  await insert([...seatsByFlight.values()].flat(), (data) => prisma.seat.createMany({ data }));
  await insert(bookings, (data) => prisma.booking.createMany({ data: data as never }));
  await insert(bookingTravelers, (data) => prisma.bookingTraveler.createMany({ data: data as never }));
  await insert(hotelBookings, (data) => prisma.hotelBooking.createMany({ data: data as never }));
  await insert(carRentals, (data) => prisma.carRental.createMany({ data: data as never }));

  console.log(`✅ Seeded ${hotelsData.length} hotels, ${carsData.length} cars, ${users.length} users, ${flights.length} flights (${upcoming.length} upcoming), ` +
    `${flights.length * seatPlan.length} seats, ${bookings.length} flight bookings, ${hotelBookings.length} hotel bookings, ${carRentals.length} car rentals.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
