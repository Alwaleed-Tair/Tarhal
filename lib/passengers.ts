/**
 * Passenger age groups and fares for flight bookings. Pure functions, so they are easy to test.
 * The age group is worked out on the Riyadh day of departure:
 *   ADULT 12 and over, CHILD 2 to 11, INFANT under 2 (on an adult's lap, no seat).
 */
import type { PassengerType } from '@prisma/client';

export const MAX_TRAVELERS = 10;
/** Share of the seat fare each group pays. An infant pays a share of the flight's base price and gets no seat. */
export const FARE_SHARE: Record<PassengerType, number> = { ADULT: 1, CHILD: 0.75, INFANT: 0.1 };

/** Whole years between a birth day and a day ("YYYY-MM-DD"). */
export function ageOn(birthDay: string, day: string): number {
  const [by, bm, bd] = birthDay.split('-').map(Number);
  const [y, m, d] = day.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export function passengerType(birthDay: string, departureDay: string): PassengerType {
  const age = ageOn(birthDay, departureDay);
  if (age < 2) return 'INFANT';
  if (age < 12) return 'CHILD';
  return 'ADULT';
}

/** Reason the group cannot fly together, or null: 1-10 people, at least one adult, no more infants than adults. */
export function groupError(types: PassengerType[]): string | null {
  if (types.length === 0) return 'Add at least one traveler';
  if (types.length > MAX_TRAVELERS) return `A booking can have at most ${MAX_TRAVELERS} travelers`;
  const adults = types.filter((t) => t === 'ADULT').length;
  const infants = types.filter((t) => t === 'INFANT').length;
  if (adults === 0) return 'Every booking needs at least one adult (12 years or older)';
  if (infants > adults) return 'Each infant must travel on the lap of an adult: add an adult or remove an infant';
  return null;
}

const money = (value: number) => Math.round(value * 100) / 100;

/** Price of one traveler: seat fare (base x seat multiplier) x group share; an infant pays a share of the base price. */
export function travelerFare(type: PassengerType, basePrice: number, seatMultiplier: number | null): number {
  if (type === 'INFANT') return money(basePrice * FARE_SHARE.INFANT);
  return money(basePrice * (seatMultiplier ?? 1) * FARE_SHARE[type]);
}

/** Seat codes in cabin order: row number, then letter ("2A" before "10A"). */
export function seatOrder(a: string, b: string): number {
  const [, ra = '0', la = ''] = a.match(/^(\d+)(.*)$/) ?? [];
  const [, rb = '0', lb = ''] = b.match(/^(\d+)(.*)$/) ?? [];
  return Number(ra) - Number(rb) || la.localeCompare(lb);
}
