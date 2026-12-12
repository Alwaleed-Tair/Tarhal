/**
 * An in-memory stand-in for the Prisma client, so the real API routes (app/api/**) run in the browser.
 * It covers what those routes use: findUnique/findFirst/findMany/count/create/update/updateMany/delete, where filters
 * (equals, in, notIn, lt/lte/gt/gte, not, contains/startsWith with mode: 'insensitive', AND/OR/NOT, relation
 * some/none/every), include/select with nested relations and _count, orderBy, skip/take, nested create,
 * unique constraints (P2002), missing rows (P2025), onDelete Restrict (P2003) and Cascade, and $transaction.
 * The data is kept in localStorage, so it survives a reload in the same browser.
 */
import { PrismaClientKnownRequestError } from './shims/prisma-client.ts';
import { seedTables } from './seed.ts';

type Row = Record<string, unknown>;
type Args = Record<string, any>;
type Relation = { model: string; kind: 'one' | 'many'; from: string; to: string; onDelete?: 'Cascade' | 'Restrict' };
type Model = { dates: string[]; decimals: string[]; unique: string[][]; defaults: () => Row; relations: Record<string, Relation> };

const one = (model: string, from: string, onDelete: 'Cascade' | 'Restrict' = 'Restrict'): Relation => ({ model, kind: 'one', from, to: 'id', onDelete });
const many = (model: string, to: string): Relation => ({ model, kind: 'many', from: 'id', to });
const stamps = ['createdAt', 'updatedAt'];

// prisma/schema.prisma, as data.
export const MODELS: Record<string, Model> = {
  user: {
    dates: ['dateOfBirth', ...stamps], decimals: [], unique: [['email'], ['phoneNumber']],
    defaults: () => ({ role: 'TRAVELER' }),
    relations: { bookings: many('booking', 'userId'), hotelBookings: many('hotelBooking', 'userId'), carRentals: many('carRental', 'userId') },
  },
  airline: {
    dates: stamps, decimals: [], unique: [['iataCode']], defaults: () => ({ logoUrl: null }),
    relations: { flights: many('flight', 'airlineId') },
  },
  flight: {
    dates: ['departureTime', 'arrivalTime', ...stamps], decimals: ['basePrice'], unique: [['flightNumber']], defaults: () => ({}),
    relations: { airline: one('airline', 'airlineId'), seats: many('seat', 'flightId'), bookings: many('booking', 'flightId') },
  },
  seat: {
    dates: ['heldUntil', ...stamps], decimals: ['priceMultiplier'], unique: [['flightId', 'seatCode']],
    defaults: () => ({ ticketClass: 'ECONOMY', priceMultiplier: 1, status: 'AVAILABLE', heldUntil: null, heldByUserId: null }),
    relations: { flight: one('flight', 'flightId', 'Cascade'), travelers: many('bookingTraveler', 'seatId') },
  },
  booking: {
    dates: stamps, decimals: ['basePrice', 'luggageFee', 'discount', 'totalPrice'], unique: [],
    defaults: () => ({ luggageFee: 0, discount: 0, paymentStatus: 'PENDING', isActive: true }),
    relations: { user: one('user', 'userId', 'Cascade'), flight: one('flight', 'flightId', 'Cascade'), travelers: many('bookingTraveler', 'bookingId') },
  },
  bookingTraveler: {
    dates: ['dateOfBirth', ...stamps], decimals: [], unique: [], defaults: () => ({}),
    relations: { booking: one('booking', 'bookingId', 'Cascade'), seat: one('seat', 'seatId', 'Cascade') },
  },
  hotel: {
    dates: stamps, decimals: ['pricePerNight'], unique: [], defaults: () => ({ address: null, imageUrl: null }),
    relations: { bookings: many('hotelBooking', 'hotelId') },
  },
  hotelBooking: {
    dates: ['checkIn', 'checkOut', ...stamps], decimals: ['totalPrice'], unique: [],
    defaults: () => ({ guests: 1, paymentStatus: 'PENDING', isActive: true }),
    relations: { user: one('user', 'userId', 'Cascade'), hotel: one('hotel', 'hotelId', 'Restrict') },
  },
  car: {
    dates: stamps, decimals: ['pricePerDay', 'insurancePricePerDay'], unique: [],
    defaults: () => ({ transmission: 'AUTOMATIC', insurancePricePerDay: 0, isAvailable: true, imageUrl: null }),
    relations: { rentals: many('carRental', 'carId') },
  },
  carRental: {
    dates: ['pickupDate', 'returnDate', ...stamps], decimals: ['totalPrice'], unique: [],
    defaults: () => ({ withInsurance: false, paymentStatus: 'PENDING', isActive: true }),
    relations: { user: one('user', 'userId', 'Cascade'), car: one('car', 'carId', 'Restrict') },
  },
};

export type Tables = Record<string, Row[]>;

// ─── Storage ─────────────────────────────────────────────

const KEY = 'tarhal-demo-db';
const VERSION = 1;
/** The sample schedule starts 10 days after the first visit; after a week the demo starts again with fresh dates. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function revive(tables: Tables): Tables {
  for (const [name, rows] of Object.entries(tables)) {
    const { dates } = MODELS[name];
    for (const row of rows) for (const field of dates) if (typeof row[field] === 'string') row[field] = new Date(row[field] as string);
  }
  return tables;
}

let seededAt = Date.now();

function fresh(): Tables {
  seededAt = Date.now();
  const seeded = seedTables(new Date(seededAt));
  for (const name of Object.keys(MODELS)) seeded[name] ??= [];
  return seeded;
}

function load(): Tables {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved?.version === VERSION && Date.now() - saved.seededAt < MAX_AGE_MS && saved.tables) {
      seededAt = saved.seededAt;
      return revive(saved.tables);
    }
  } catch { /* unreadable: start again */ }
  return fresh();
}

let tables: Tables = load();
let dirty = true;

/** Writes the data to localStorage after a request that changed it (called by the adapter). */
export function persist() {
  if (!dirty) return;
  try { localStorage.setItem(KEY, JSON.stringify({ version: VERSION, seededAt, tables })); dirty = false; } catch { /* storage full or blocked: keep it in memory */ }
}

/** Throws the demo data away and seeds it again (used by the "reset demo" link and the tests). */
export function resetDemoData() {
  tables = fresh();
  dirty = true;
  persist();
}

// ─── Values ──────────────────────────────────────────────

const isPlain = (v: unknown): v is Args => !!v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v);
const money = (v: unknown) => Math.round(Number(v) * 100) / 100;

function store(model: string, field: string, value: unknown): unknown {
  const m = MODELS[model];
  if (value === null || value === undefined) return value ?? null;
  if (m.dates.includes(field)) return value instanceof Date ? new Date(value) : new Date(value as string);
  if (m.decimals.includes(field)) return money(value);
  return value;
}

/** What a query returns for one column: Decimal columns read as strings, like Prisma's Decimal in JSON. */
function read(model: string, field: string, value: unknown): unknown {
  if (value instanceof Date) return new Date(value);
  if (value !== null && value !== undefined && MODELS[model].decimals.includes(field)) return String(value);
  return value;
}

function compare(a: unknown, b: unknown): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1;
  if (b === null || b === undefined) return 1;
  if (a instanceof Date || b instanceof Date) return new Date(a as Date).getTime() - new Date(b as Date).getTime();
  if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b);
  if (typeof a === 'boolean') return Number(a) - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
const same = (a: unknown, b: unknown) => (a === null || b === null || a === undefined || b === undefined ? a == b : compare(a, b) === 0);

function fieldMatches(value: unknown, cond: unknown): boolean {
  if (cond === undefined) return true;
  if (!isPlain(cond)) return same(value, cond);
  const insensitive = cond.mode === 'insensitive';
  // Insensitive filters run as ILIKE on PostgreSQL, so callers escape \ % _ ; undo that here.
  const text = (v: unknown) => (typeof v === 'string' ? (insensitive ? v.replace(/\\([\\%_])/g, '$1').toLowerCase() : v) : v);
  const val = typeof value === 'string' && insensitive ? value.toLowerCase() : value;
  for (const [op, arg] of Object.entries(cond)) {
    if (arg === undefined || op === 'mode') continue;
    switch (op) {
      case 'equals': if (!same(val, text(arg))) return false; break;
      case 'in': if (!(arg as unknown[]).some((x) => same(val, text(x)))) return false; break;
      case 'notIn': if ((arg as unknown[]).some((x) => same(val, text(x)))) return false; break;
      case 'lt': if (value === null || compare(value, arg) >= 0) return false; break;
      case 'lte': if (value === null || compare(value, arg) > 0) return false; break;
      case 'gt': if (value === null || compare(value, arg) <= 0) return false; break;
      case 'gte': if (value === null || compare(value, arg) < 0) return false; break;
      case 'not': if (isPlain(arg) ? fieldMatches(value, arg) : same(val, text(arg))) return false; break;
      case 'contains': if (typeof val !== 'string' || !val.includes(String(text(arg)))) return false; break;
      case 'startsWith': if (typeof val !== 'string' || !val.startsWith(String(text(arg)))) return false; break;
      case 'endsWith': if (typeof val !== 'string' || !val.endsWith(String(text(arg)))) return false; break;
      default: throw new Error(`Demo database: unsupported filter "${op}"`);
    }
  }
  return true;
}

// ─── Relations ───────────────────────────────────────────

function related(model: string, row: Row, key: string): Row[] {
  const rel = MODELS[model].relations[key];
  return tables[rel.model].filter((other) => same(other[rel.to], row[rel.from]));
}

function matches(model: string, row: Row, where: Args | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'AND') { if (!(Array.isArray(cond) ? cond : [cond]).every((w) => matches(model, row, w))) return false; continue; }
    if (key === 'OR') { if (!(cond as Args[]).some((w) => matches(model, row, w))) return false; continue; }
    if (key === 'NOT') { if ((Array.isArray(cond) ? cond : [cond]).some((w) => matches(model, row, w))) return false; continue; }
    const rel = MODELS[model].relations[key];
    if (!rel) { if (!fieldMatches(row[key], cond)) return false; continue; }
    const others = related(model, row, key);
    if (rel.kind === 'many') {
      if (cond.some !== undefined && !others.some((o) => matches(rel.model, o, cond.some))) return false;
      if (cond.none !== undefined && others.some((o) => matches(rel.model, o, cond.none))) return false;
      if (cond.every !== undefined && !others.every((o) => matches(rel.model, o, cond.every))) return false;
    } else {
      const other = others[0];
      if (cond === null || cond.is === null) { if (other) return false; continue; }
      if (cond.isNot !== undefined) { if (other && matches(rel.model, other, cond.isNot)) return false; continue; }
      if (!other || !matches(rel.model, other, cond.is ?? cond)) return false;
    }
  }
  return true;
}

function sort(rows: Row[], orderBy: Args | Args[] | undefined): Row[] {
  if (!orderBy) return rows;
  const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((o) => Object.entries(o));
  return [...rows].sort((a, b) => {
    for (const [field, dir] of keys) {
      const c = compare(a[field], b[field]);
      if (c) return dir === 'desc' ? -c : c;
    }
    return 0;
  });
}

function page(rows: Row[], args: Args): Row[] {
  const skip = args.skip ?? 0;
  return rows.slice(skip, args.take === undefined ? undefined : skip + args.take);
}

function counts(model: string, row: Row, spec: Args | true): Record<string, number> {
  const relations = MODELS[model].relations;
  const wanted = spec === true ? Object.fromEntries(Object.keys(relations).filter((k) => relations[k].kind === 'many').map((k) => [k, true])) : spec.select ?? {};
  return Object.fromEntries(Object.entries(wanted).filter(([, v]) => v).map(([key, v]) => [key, related(model, row, key).filter((o) => matches(relations[key].model, o, isPlain(v) ? v.where : undefined)).length]));
}

function loadRelation(model: string, row: Row, key: string, args: Args) {
  const rel = MODELS[model].relations[key];
  const others = related(model, row, key);
  if (rel.kind === 'one') return others[0] ? shape(rel.model, others[0], args) : null;
  return page(sort(others.filter((o) => matches(rel.model, o, args.where)), args.orderBy), args).map((o) => shape(rel.model, o, args));
}

/** The row as a query returns it: a copy, with select/include applied. */
function shape(model: string, row: Row, args: Args = {}): Row {
  const relations = MODELS[model].relations;
  const out: Row = {};
  if (args.select) {
    for (const [key, v] of Object.entries(args.select)) {
      if (!v) continue;
      if (key === '_count') out._count = counts(model, row, v as Args | true);
      else if (relations[key]) out[key] = loadRelation(model, row, key, v === true ? {} : (v as Args));
      else out[key] = read(model, key, row[key]);
    }
    return out;
  }
  for (const [key, value] of Object.entries(row)) out[key] = read(model, key, value);
  for (const [key, v] of Object.entries(args.include ?? {})) {
    if (!v) continue;
    if (key === '_count') out._count = counts(model, row, v as Args | true);
    else out[key] = loadRelation(model, row, key, v === true ? {} : (v as Args));
  }
  return out;
}

// ─── Writes ──────────────────────────────────────────────

const fail = (code: string, message: string, meta?: Record<string, unknown>) => new PrismaClientKnownRequestError(message, { code, meta });

/** P2002 when another row already has these unique values. `self` is the stored row being updated (or the new row). */
function checkUnique(model: string, row: Row, self: Row = row) {
  for (const fields of [['id'], ...MODELS[model].unique]) {
    if (tables[model].some((other) => other !== self && fields.every((f) => same(other[f], row[f])))) {
      throw fail('P2002', `Unique constraint failed on the fields: (${fields.join(', ')})`, { target: fields });
    }
  }
}

function insert(model: string, data: Args): Row {
  const now = new Date();
  const row: Row = { id: crypto.randomUUID(), ...MODELS[model].defaults(), createdAt: now, updatedAt: now };
  const nested: [string, Args][] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (MODELS[model].relations[key]) nested.push([key, value as Args]);
    else row[key] = store(model, key, value);
  }
  for (const [key, payload] of nested) {
    const rel = MODELS[model].relations[key];
    if (rel.kind === 'one' && payload.connect) row[rel.from] = payload.connect[rel.to];
  }
  checkUnique(model, row);
  tables[model].push(row);
  for (const [key, payload] of nested) {
    const rel = MODELS[model].relations[key];
    if (rel.kind !== 'many') continue;
    const children = [...(payload.create ? (Array.isArray(payload.create) ? payload.create : [payload.create]) : []), ...(payload.createMany?.data ?? [])];
    for (const child of children) insert(rel.model, { ...child, [rel.to]: row[rel.from] });
  }
  dirty = true;
  return row;
}

function apply(model: string, row: Row, data: Args) {
  const next: Row = { ...row };
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || MODELS[model].relations[key]) continue;
    if (isPlain(value)) {
      const current = Number(row[key] ?? 0);
      if ('set' in value) next[key] = store(model, key, value.set);
      else if ('increment' in value) next[key] = store(model, key, current + Number(value.increment));
      else if ('decrement' in value) next[key] = store(model, key, current - Number(value.decrement));
      else if ('multiply' in value) next[key] = store(model, key, current * Number(value.multiply));
      else if ('divide' in value) next[key] = store(model, key, current / Number(value.divide));
      continue;
    }
    next[key] = store(model, key, value);
  }
  next.updatedAt = new Date();
  checkUnique(model, next, row);
  Object.assign(row, next);
  dirty = true;
}

function remove(model: string, row: Row) {
  // Rows that point at this one: Restrict refuses (P2003), Cascade deletes them too.
  for (const [childModel, def] of Object.entries(MODELS)) {
    for (const rel of Object.values(def.relations)) {
      if (rel.kind !== 'one' || rel.model !== model) continue;
      const children = tables[childModel].filter((c) => same(c[rel.from], row[rel.to]));
      if (!children.length) continue;
      if (rel.onDelete !== 'Cascade') throw fail('P2003', `Foreign key constraint failed on the field: ${rel.from}`, { field_name: rel.from });
      for (const child of children) remove(childModel, child);
    }
  }
  tables[model] = tables[model].filter((r) => r !== row);
  dirty = true;
}

// ─── Client ──────────────────────────────────────────────

function delegate(model: string) {
  const find = (where?: Args) => tables[model].filter((r) => matches(model, r, where));
  const mustFind = (where: Args, what: string) => {
    const row = find(where)[0];
    if (!row) throw fail('P2025', `An operation failed because it depends on one or more records that were required but not found. ${what}`);
    return row;
  };
  return {
    async findUnique(args: Args) { const row = find(args.where)[0]; return row ? shape(model, row, args) : null; },
    async findUniqueOrThrow(args: Args) { return shape(model, mustFind(args.where, 'Record not found'), args); },
    async findFirst(args: Args = {}) { const row = sort(find(args.where), args.orderBy)[(args.skip ?? 0)]; return row ? shape(model, row, args) : null; },
    async findMany(args: Args = {}) { return page(sort(find(args.where), args.orderBy), args).map((r) => shape(model, r, args)); },
    async count(args: Args = {}) { return find(args.where).length; },
    async create(args: Args) { return shape(model, insert(model, args.data), args); },
    async createMany(args: Args) { for (const data of args.data) insert(model, data); return { count: args.data.length }; },
    async update(args: Args) { const row = mustFind(args.where, 'Record to update not found.'); apply(model, row, args.data); return shape(model, row, args); },
    async updateMany(args: Args) { const rows = find(args.where); for (const row of rows) apply(model, row, args.data); return { count: rows.length }; },
    async delete(args: Args) { const row = mustFind(args.where, 'Record to delete does not exist.'); const result = shape(model, row, args); remove(model, row); return result; },
    async deleteMany(args: Args = {}) { const rows = find(args.where); for (const row of rows) remove(model, row); return { count: rows.length }; },
  };
}

type Client = Record<string, ReturnType<typeof delegate>> & {
  $transaction<T>(work: ((tx: Client) => Promise<T>) | Promise<unknown>[], options?: unknown): Promise<T>;
};

export const prisma = Object.fromEntries(Object.keys(MODELS).map((m) => [m, delegate(m)])) as Client;

/**
 * An interactive transaction runs on a copy of the data that is kept only when it succeeds, so a thrown error
 * leaves nothing half-written (the adapter runs one request at a time, so nothing else writes meanwhile).
 */
prisma.$transaction = (async (work: ((tx: Client) => Promise<unknown>) | Promise<unknown>[]) => {
  if (Array.isArray(work)) return Promise.all(work);
  const before = structuredClone(tables);
  try { return await work(prisma); } catch (error) { tables = before; throw error; }
}) as Client['$transaction'];
