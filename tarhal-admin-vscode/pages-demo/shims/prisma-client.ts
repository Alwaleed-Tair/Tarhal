/** The runtime values of @prisma/client that the API routes use (enums, error class, isolation levels). */
export class PrismaClientKnownRequestError extends Error {
  readonly code: string;
  readonly meta?: Record<string, unknown>;
  readonly clientVersion = 'pages-demo';
  constructor(message: string, options: { code: string; meta?: Record<string, unknown> }) {
    super(message);
    this.name = 'PrismaClientKnownRequestError';
    this.code = options.code;
    this.meta = options.meta;
  }
}

export const Prisma = {
  PrismaClientKnownRequestError,
  TransactionIsolationLevel: { ReadUncommitted: 'ReadUncommitted', ReadCommitted: 'ReadCommitted', RepeatableRead: 'RepeatableRead', Serializable: 'Serializable' },
} as const;

export const Role = { TRAVELER: 'TRAVELER', ADMIN: 'ADMIN' } as const;
export const SeatStatus = { AVAILABLE: 'AVAILABLE', HELD: 'HELD', BOOKED: 'BOOKED' } as const;
export const PaymentStatus = { PENDING: 'PENDING', PAID: 'PAID', FAILED: 'FAILED', REFUNDED: 'REFUNDED' } as const;
export const TicketClass = { ECONOMY: 'ECONOMY', BUSINESS: 'BUSINESS', FIRST: 'FIRST' } as const;
export const Transmission = { AUTOMATIC: 'AUTOMATIC', MANUAL: 'MANUAL' } as const;

export class PrismaClient {
  constructor() { throw new Error('The demo uses its in-browser database (pages-demo/db.ts), not PrismaClient'); }
}
