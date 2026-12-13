import { isoToRiyadhLocal } from '@/i18n/format';
import type { TranslationKey } from '@/i18n/translations';
import { httpStatus, isServerUnreachable } from '@/services/api';

/**
 * Shared helpers for the passenger pages (Tariq's flow). Everything here is about real data:
 * the API stores flights with airport codes (RUH, JED...) and UTC times, and the pages show city names and Riyadh time.
 */

/**
 * Cities you can fly to and from: only cities with an airport in the data (Khobar uses Dammam's airport, Umluj has none,
 * so neither is offered as a flight city).
 */
export const TRIP_CITIES = ['Riyadh', 'Jeddah', 'Dammam', 'Madinah', 'Abha', 'Al Baha', 'Taif', 'AlUla'] as const;
export type TripCity = (typeof TRIP_CITIES)[number];

/** Airport code of each city, as used by GET /api/flights/search. */
export const AIRPORT: Record<TripCity, string> = {
  Riyadh: 'RUH', Jeddah: 'JED', Dammam: 'DMM', Madinah: 'MED', Abha: 'AHB', 'Al Baha': 'ABT', Taif: 'TIF', AlUla: 'ULH',
};
/** Airport code -> city of the trip. */
export const AIRPORT_CITY: Record<string, TripCity> = Object.fromEntries(Object.entries(AIRPORT).map(([city, code]) => [code, city as TripCity]));

/** Cities served by an airport city, for hotels and cars: King Fahd airport (DMM) serves Dammam and Khobar. */
export const SERVED_CITIES: Record<string, string[]> = { Dammam: ['Dammam', 'Khobar'] };
export const servedCities = (city: string) => SERVED_CITIES[city] ?? [city];
/** The trip city whose airport serves a hotel or car city (Khobar -> Dammam), or null when no flight goes there (Umluj). */
export const airportCityFor = (city: string): TripCity | null => TRIP_CITIES.find((c) => servedCities(c).includes(city)) ?? null;

/** Age groups, worked out on the day of the flight like the server: adult 12+, child 2-11, infant under 2 (on a lap, no seat). */
export type PassengerType = 'ADULT' | 'CHILD' | 'INFANT';
export type Party = { adults: number; children: number; infants: number };
export const MAX_TRAVELERS = 10;
export const partySize = (p: Party) => p.adults + p.children + p.infants;
/** Travelers who take a seat (infants sit on a lap). */
export const seatCount = (p: Party) => p.adults + p.children;
/** The travelers in form order: adults, then children, then infants. */
export const partyTypes = (p: Party): PassengerType[] => [...Array(p.adults).fill('ADULT'), ...Array(p.children).fill('CHILD'), ...Array(p.infants).fill('INFANT')];
export function ageOn(birthDay: string, day: string): number {
  const [by, bm, bd] = birthDay.split('-').map(Number);
  const [y, m, d] = day.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
export function passengerTypeOn(birthDay: string, day: string): PassengerType {
  const age = ageOn(birthDay, day);
  return age < 2 ? 'INFANT' : age < 12 ? 'CHILD' : 'ADULT';
}
/** Share of the seat fare: child 75%; an infant pays 10% of the base price. Same as the server. */
export const FARE_SHARE: Record<PassengerType, number> = { ADULT: 1, CHILD: 0.75, INFANT: 0.1 };

const CITY_KEY: Record<string, TranslationKey> = {
  AlUla: 'tpCityAlUla', Khobar: 'tpCityKhobar', Abha: 'tpCityAbha', 'Al Baha': 'tpCityAlBaha', Riyadh: 'tpCityRiyadh',
  Dammam: 'tpCityDammam', Umluj: 'tpCityUmluj', Taif: 'tpCityTaif', Jeddah: 'tpCityJeddah', Madinah: 'tpCityMadinah',
  // Spellings used in the travel guide (data/cities.ts).
  // His travel-guide spellings keep his English; Arabic is the same city name.
  'Al Khobar': 'tpGuideAlKhobar', 'Al-Bahah': 'tpGuideAlBahah', 'Al-Taif': 'tpGuideAlTaif', 'Al-Dammam': 'tpGuideAlDammam',
};

const REGION_KEY: Record<string, TranslationKey> = {
  'Red Sea coast': 'tpRegionRedSea', 'Asir highlands': 'tpRegionAsir', 'Eastern Province': 'tpRegionEastern', Highlands: 'tpRegionHighlands',
  'Mountain escape': 'tpRegionMountain', 'Central Saudi Arabia': 'tpRegionCentral', 'Northwest Saudi Arabia': 'tpRegionNorthwest',
};
/** Region of a travel-guide city in the page language. */
export const regionLabel = (t: (key: TranslationKey) => string, region: string) => (REGION_KEY[region] ? t(REGION_KEY[region]) : region);
/** Airport code -> city, for flights that come back from the API. DMM is shown as Dammam. */
const CODE_CITY: Record<string, string> = AIRPORT_CITY;

/** City name in the page language. Unknown names and codes are shown as they are. */
export function cityLabel(t: (key: TranslationKey) => string, nameOrCode: string): string {
  const name = CODE_CITY[nameOrCode] ?? nameOrCode;
  return CITY_KEY[name] ? t(CITY_KEY[name]) : nameOrCode;
}

/** "2027-01-10T08:00:00.000Z" -> "11:00" in Riyadh time. */
export const riyadhTime = (iso: string) => isoToRiyadhLocal(iso).slice(11, 16);
/** "2027-01-10T08:00:00.000Z" -> "2027-01-10T11:00" (Riyadh time, for datetime-local inputs). */
export const riyadhDateTime = (iso: string) => isoToRiyadhLocal(iso).slice(0, 16);
/** "2027-01-10T11:00" (Riyadh) +/- minutes -> the same format. */
export function addMinutes(local: string, minutes: number): string {
  const ms = Date.parse(`${local}:00Z`) + minutes * 60_000;
  return new Date(ms).toISOString().slice(0, 16);
}
/** Rounds a Riyadh time "YYYY-MM-DDTHH:mm" up to the next half hour. */
export function ceilHalfHour(local: string): string {
  const ms = Date.parse(`${local}:00Z`);
  const step = 30 * 60_000;
  return new Date(Math.ceil(ms / step) * step).toISOString().slice(0, 16);
}

/** "2027-01-10T22:30:00.000Z" -> "2027-01-11" (the Riyadh day). */
export const riyadhDay = (iso: string) => isoToRiyadhLocal(iso).slice(0, 10);

/** Today in Riyadh, "YYYY-MM-DD". */
export const riyadhToday = () => isoToRiyadhLocal(new Date().toISOString()).slice(0, 10);
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Flight length in minutes, from the real departure and arrival times. */
export const durationMinutes = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));

/**
 * A friendly, translated reason for a failed request. 401 is handled by the caller (it sends the traveler to log in),
 * but it still has a message in case a page shows it.
 */
export function errorKey(error: unknown, conflict: TranslationKey = 'tpErr409'): TranslationKey {
  if (isServerUnreachable(error)) return 'tpErrOffline';
  switch (httpStatus(error)) {
    case 400: return 'tpErr400';
    case 401: return 'tpErr401';
    case 403: return 'tpErr403';
    case 404: return 'tpErr404';
    case 409: return conflict;
    case undefined: return 'tpErrOffline';
    default: return 'tpErr500';
  }
}

/** A booking in progress, kept for the trip to the login page and back. */
export const DRAFT_KEY = 'tarhal-trip-draft';
