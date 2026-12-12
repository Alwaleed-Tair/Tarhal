import test from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, groupError, passengerType, seatOrder, travelerFare } from '../lib/passengers.ts';

test('age group is worked out on the day of departure', () => {
  assert.equal(ageOn('2014-12-20', '2026-12-19'), 11);
  assert.equal(ageOn('2014-12-20', '2026-12-20'), 12);
  assert.equal(passengerType('2014-12-20', '2026-12-19'), 'CHILD');
  assert.equal(passengerType('2014-12-20', '2026-12-20'), 'ADULT');
  assert.equal(passengerType('2024-12-21', '2026-12-20'), 'INFANT');
  assert.equal(passengerType('2024-12-20', '2026-12-20'), 'CHILD');
  assert.equal(passengerType('1990-01-01', '2026-12-20'), 'ADULT');
});

test('group rules: 1-10 travelers, an adult, no more infants than adults', () => {
  assert.equal(groupError(['ADULT']), null);
  assert.equal(groupError(['ADULT', 'CHILD', 'INFANT']), null);
  assert.match(groupError([]) ?? '', /at least one/);
  assert.match(groupError(['CHILD', 'CHILD']) ?? '', /adult/);
  assert.match(groupError(['ADULT', 'INFANT', 'INFANT']) ?? '', /lap/);
  assert.equal(groupError(Array(10).fill('ADULT')), null);
  assert.match(groupError(Array(11).fill('ADULT')) ?? '', /at most 10/);
});

test('fares: child 75% of the seat fare, infant 10% of the base price', () => {
  assert.equal(travelerFare('ADULT', 500, 1.5), 750);
  assert.equal(travelerFare('CHILD', 500, 1.5), 562.5);
  assert.equal(travelerFare('INFANT', 500, null), 50);
});

test('seats are ordered by row number, then letter', () => {
  assert.deepEqual(['10A', '2B', '2A', '1D'].sort(seatOrder), ['1D', '2A', '2B', '10A']);
});

test('car rental times: Riyadh time, billed per started 24 hours', async () => {
  const { rentalRange } = await import('../lib/stays.ts');
  const now = new Date('2026-12-12T09:00:00Z');
  const r = rentalRange('2026-12-20T10:30', '2026-12-22T09:00', now);
  assert.equal(r.start.toISOString(), '2026-12-20T07:30:00.000Z');
  assert.equal(r.nights, 2);
  assert.equal(rentalRange('2026-12-20T10:30', '2026-12-22T11:00', now).nights, 3);
  assert.equal(rentalRange('2026-12-20', '2026-12-23', now).nights, 3);
  assert.throws(() => rentalRange('2026-12-12T08:00', '2026-12-13T08:00', now), /past/);
  assert.throws(() => rentalRange('2026-12-20T10:30', '2026-12-20T09:00', now), /after/);
});
