import type { Prisma } from '@prisma/client';
import { StayError, rentalRange } from './stays.ts';

export class FilterError extends Error {}

function read(params: URLSearchParams, key: string): string | undefined {
  const values = params.getAll(key);
  if (!values.length) return undefined;
  if (values.length !== 1 || !values[0].trim()) {
    throw new FilterError(`${key} must have one non-empty value`);
  }
  return values[0].trim();
}

function price(params: URLSearchParams, key: string): string | undefined {
  const value = read(params, key);
  if (value === undefined) return undefined;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) {
    throw new FilterError(`${key} must be between 0 and 99999999.99 with at most two decimal places`);
  }
  return value;
}

function priceRange(params: URLSearchParams) {
  const min = price(params, 'minPrice');
  const max = price(params, 'maxPrice');
  if (min !== undefined && max !== undefined && Number(min) > Number(max)) {
    throw new FilterError('minPrice must not exceed maxPrice');
  }
  return { ...(min !== undefined && { gte: min }), ...(max !== undefined && { lte: max }) };
}

function textFilter(params: URLSearchParams, key: string) {
  const value = read(params, key);
  if (value === undefined) return undefined;
  if (value.length > 100) throw new FilterError(`${key} must be at most 100 characters`);
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new FilterError(`${key} must not contain control characters`);
  // PostgreSQL case-insensitive equality uses ILIKE; escape its pattern characters.
  return { equals: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}

function checkKeys(params: URLSearchParams, allowed: string[]) {
  for (const key of params.keys()) {
    if (!allowed.includes(key) && !['page', 'pageSize'].includes(key)) throw new FilterError(`Unknown filter: ${key}`);
  }
}

export function hotelFilters(params: URLSearchParams): Prisma.HotelWhereInput {
  checkKeys(params, ['minPrice', 'maxPrice', 'minRating', 'roomType', 'city', 'name']);
  const name = textFilter(params, 'name');
  const rawRating = read(params, 'minRating');
  if (rawRating !== undefined &&
      (!/^\d(\.\d+)?$/.test(rawRating) || Number(rawRating) < 1 || Number(rawRating) > 5)) {
    throw new FilterError('minRating must be between 1 and 5');
  }
  return {
    pricePerNight: priceRange(params),
    ...(rawRating !== undefined && { rating: { gte: Number(rawRating) } }),
    roomType: textFilter(params, 'roomType'),
    city: textFilter(params, 'city'),
    // name: part of the hotel's name, any letter case (the admin Hotels search).
    ...(name && { name: { contains: name.equals, mode: 'insensitive' as const } }),
  };
}

export function carFilters(params: URLSearchParams): Prisma.CarWhereInput {
  checkKeys(params, ['minPrice', 'maxPrice', 'category', 'city', 'make', 'minSeats', 'minYear', 'transmission', 'pickupDate', 'returnDate']);
  function minimum(key: string, max: number) {
    const raw = read(params, key);
    if (raw === undefined) return undefined;
    if (!/^[1-9]\d*$/.test(raw) || Number(raw) > max) throw new FilterError(`${key} must be a positive whole number up to ${max}`);
    return { gte: Number(raw) };
  }
  const transmission = read(params, 'transmission');
  if (transmission !== undefined && !['AUTOMATIC', 'MANUAL'].includes(transmission)) throw new FilterError('transmission must be AUTOMATIC or MANUAL');
  return { pricePerDay: priceRange(params), category: textFilter(params, 'category'),
    isAvailable: true, city: textFilter(params, 'city'), make: textFilter(params, 'make'),
    seats: minimum('minSeats', 100), year: minimum('minYear', 9999),
    ...(transmission !== undefined && { transmission: transmission as 'AUTOMATIC' | 'MANUAL' }),
    ...freeForDays(params),
  };
}

/**
 * pickupDate + returnDate (YYYY-MM-DD, the same rules as POST /api/car-rentals): leave out cars with an active rental
 * on any of those days (the same overlap test as the booking), so the list only offers cars that can be booked.
 */
function freeForDays(params: URLSearchParams): Prisma.CarWhereInput {
  const pickup = read(params, 'pickupDate');
  const back = read(params, 'returnDate');
  if (pickup === undefined && back === undefined) return {};
  if (pickup === undefined || back === undefined) throw new FilterError('pickupDate and returnDate must be sent together');
  try {
    const { start, end } = rentalRange(pickup, back);
    return { rentals: { none: { isActive: true, pickupDate: { lt: end }, returnDate: { gt: start } } } };
  } catch (error) {
    if (error instanceof StayError) throw new FilterError(error.message);
    throw error;
  }
}

export function catalogPagination(params: URLSearchParams) {
  function integer(key: string, fallback: number, maximum: number) {
    const raw = read(params, key);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(value) || value > maximum) {
      throw new FilterError(`${key} must be a whole number between 1 and ${maximum}`);
    }
    return value;
  }
  const page = integer('page', 1, 2147483647);
  const pageSize = integer('pageSize', 20, 100);
  const skip = (page - 1) * pageSize;
  if (skip > 2147483647) throw new FilterError('Requested page is too large; reduce page or pageSize');
  return { page, pageSize, skip, take: pageSize };
}

export function paginationMetadata(page: number, pageSize: number, total: number) {
  const totalPages = Math.ceil(total / pageSize);
  return { page, pageSize, total, totalPages, hasNextPage: page < totalPages, hasPreviousPage: page > 1 && totalPages > 0 };
}
