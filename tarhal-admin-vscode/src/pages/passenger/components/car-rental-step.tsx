import { CatalogPhoto } from '@/components/catalog-photo';
import { Dropdown } from '@/components/dropdown';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarClock, CarFront, Check, MapPin, UsersRound } from 'lucide-react';
import { Money } from '@/components/money';
import type { ResourceRow } from '@/data/demoData';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { carService } from '@/services/carService';
import { translateCarCategory } from '@/i18n/labels';
import { useDemoState } from '@/store/demoStore';
import { addMinutes, cityLabel, errorKey } from '../trip';

/** pickup and returnDate are Riyadh times "YYYY-MM-DDTHH:mm" (POST /api/car-rentals accepts them). */
export type CarPlan = { carId: string; location: string; pickup: string; returnDate: string; car: string; dailyRate: number; imageUrl?: string };

/**
 * Where a car can be picked up on this trip, and when: in the arrival city after the flight lands (back before the flight home),
 * or, on a round trip, in the home city after the flight back lands.
 */
export type CarPlace = { city: string; when: 'arrival' | 'home'; earliest: string; latest: string | null };

type Props = { places: CarPlace[]; initial?: CarPlan | null; prefer?: { id: string; city: string } | null; onBack: () => void; onSkip: () => void; onComplete: (plan: CarPlan) => void };

const MAX_DAYS = 30;
const DAY_MS = 86_400_000;
const minutesBetween = (a: string, b: string) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60_000;
/** Billed per started 24 hours, like the server. */
export const rentalDays = (pickup: string, back: string) => Math.max(1, Math.ceil((Date.parse(`${back.length === 10 ? `${back}T00:00` : back}:00Z`) - Date.parse(`${pickup.length === 10 ? `${pickup}T00:00` : pickup}:00Z`)) / DAY_MS));

function defaultsFor(place: CarPlace): { pickup: string; back: string } {
  const back = place.latest ?? addMinutes(place.earliest, 3 * 24 * 60);
  return { pickup: place.earliest, back: minutesBetween(place.earliest, back) > MAX_DAYS * 24 * 60 ? addMinutes(place.earliest, MAX_DAYS * 24 * 60) : back };
}

/**
 * The car step on the real available cars of GET /api/cars?city= (free for the chosen times). Only the trip's cities are offered,
 * and the times follow the flights: pick up after landing, return before the flight home. Rented when the trip is confirmed.
 */
export default function CarRentalStep({ places, initial = null, prefer = null, onBack, onSkip, onComplete }: Props) {
  const t = useT();
  const format = useFormat();
  const { language } = useDemoState().settings;
  const placeKey = (p: CarPlace) => `${p.when}:${p.city}`;
  const [key, setKey] = useState(() => {
    const match = (initial && places.find((p) => p.city === initial.location)) || (prefer && places.find((p) => p.city === prefer.city));
    return placeKey(match || places[0]);
  });
  const place = places.find((p) => placeKey(p) === key) ?? places[0];
  const [pickup, setPickup] = useState(() => (initial && initial.location === place.city ? initial.pickup : defaultsFor(place).pickup));
  const [returnDate, setReturnDate] = useState(() => (initial && initial.location === place.city ? initial.returnDate : defaultsFor(place).back));
  const [cars, setCars] = useState<ResourceRow[] | null>(null);
  const [allBooked, setAllBooked] = useState(false);
  const [loadError, setLoadError] = useState<TranslationKey | null>(null);
  // A car picked in the assistant is selected when it is offered here.
  const [carId, setCarId] = useState<string | null>(initial?.carId ?? (prefer && places.some((p) => p.city === prefer.city) ? prefer.id : null));
  const [error, setError] = useState<TranslationKey | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [preferMissing, setPreferMissing] = useState(false);

  /** Reason the times do not fit the trip, or null. */
  const timeProblem = (from: string, to: string): TranslationKey | null => {
    if (!from || !to) return 'tpErrRentalDates';
    if (from < place.earliest) return place.when === 'arrival' ? 'tpErrPickupBeforeLanding' : 'tpErrPickupBeforeHome';
    if (to <= from) return 'tpErrReturnBeforePickup';
    if (place.latest && to > place.latest) return 'tpErrReturnAfterFlight';
    if (minutesBetween(from, to) > MAX_DAYS * 24 * 60) return 'tpErrRentalTooLong';
    return null;
  };
  const problem = timeProblem(pickup, returnDate);

  const choosePlace = (value: string) => {
    const next = places.find((p) => placeKey(p) === value);
    if (!next) return;
    setKey(value);
    const d = defaultsFor(next);
    setPickup(d.pickup);
    setReturnDate(d.back);
    setCarId(null);
    setError(null);
  };

  useEffect(() => {
    let live = true;
    setCars(null);
    setLoadError(null);
    // Only cars that are free for the chosen times (when the times are valid; the form explains wrong times itself).
    const times = problem ? {} : { pickupDate: pickup, returnDate };
    setAllBooked(false);
    const wantedId = prefer && prefer.city === place.city ? prefer.id : null;
    carService.list({ page: 1, pageSize: wantedId ? 50 : 6, city: place.city, ...times })
      .then(async ({ rows: all }) => {
        const found = wantedId ? all.find((row) => String(row.apiId) === wantedId) : undefined;
        const rows = found ? [found, ...all.filter((row) => row !== found)].slice(0, 6) : all.slice(0, 6);
        if (live) setPreferMissing(Boolean(wantedId) && !found);
        if (rows.length === 0 && 'pickupDate' in times) {
          const any = await carService.list({ page: 1, pageSize: 1, city: place.city }).catch(() => null);
          if (live) setAllBooked(Boolean(any && any.rows.length));
        }
        if (live) setCars(rows);
      })
      .catch((err) => { if (live) setLoadError(errorKey(err)); });
    return () => { live = false; };
  }, [place.city, pickup, returnDate, attempt, problem]);

  const selectedCar = cars?.find((car) => String(car.apiId) === carId) ?? null;
  const days = useMemo(() => rentalDays(pickup, returnDate), [pickup, returnDate]);
  const estimatedTotal = selectedCar ? selectedCar.price * days : 0;
  const when = (local: string) => `${format.dayMonth(local.slice(0, 10))} · ${local.slice(11, 16)}`;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (problem) { setError(problem); return; }
    if (!selectedCar) { setError('tpChooseCar'); return; }
    setError(null);
    onComplete({ carId: String(selectedCar.apiId), location: place.city, pickup, returnDate, car: selectedCar.id, dailyRate: selectedCar.price, imageUrl: selectedCar.imageUrl });
  };

  return (
    <section className="step-panel car-step" aria-labelledby="car-step-title" data-testid="panel-car-rental">
      <div className="step-heading">
        <div>
          <p className="step-kicker"><span className="step-kicker-mark"><CarFront size={15} /></span>{t('tpCarKicker')}</p>
          <h2 id="car-step-title">{t('tpCarTitle')}</h2>
          <p className="step-intro">{t('tpCarTripIntro')}</p>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate>
        <div className="rental-fields">
          <div className="rental-field location-field">
            <span className="field-label" id="car-location-label">{t('tpPickupLocation')}</span>
            <span className="rental-input-wrap">
              <MapPin size={17} aria-hidden="true" />
              <Dropdown variant="inline" labelledBy="car-location-label" label={t('tpPickupLocation')} value={key} onChange={choosePlace}
                testId="select-car-location" options={places.map((p) => ({ value: placeKey(p), label: `${cityLabel(t, p.city)} · ${t(p.when === 'arrival' ? 'tpCarAtArrival' : 'tpCarAtHome')}` }))} />
            </span>
          </div>
          <label className="rental-field">
            <span className="field-label">{t('tpPickupTime')}</span>
            <span className="rental-input-wrap">
              <CalendarClock size={17} aria-hidden="true" />
              <input type="datetime-local" dir="ltr" step={1800} value={pickup} min={place.earliest} max={place.latest ?? undefined}
                onChange={(event) => { setPickup(event.target.value); setError(null); }} data-testid="input-car-pickup-date" aria-label={t('tpPickupTime')} />
            </span>
          </label>
          <label className="rental-field">
            <span className="field-label">{t('tpReturnTime')}</span>
            <span className="rental-input-wrap">
              <CalendarClock size={17} aria-hidden="true" />
              <input type="datetime-local" dir="ltr" step={1800} value={returnDate} min={pickup || place.earliest} max={place.latest ?? undefined}
                onChange={(event) => { setReturnDate(event.target.value); setError(null); }} data-testid="input-car-return-date" aria-label={t('tpReturnTime')} />
            </span>
          </label>
        </div>
        <p className="rental-window-note" data-testid="text-car-window">
          {t(place.when === 'arrival' ? 'tpCarWindowArrival' : 'tpCarWindowHome', { from: when(place.earliest) })}
          {place.latest && <> · {t('tpCarWindowReturn', { to: when(place.latest) })}</>}
        </p>

        <div className="car-choice-heading">
          <div>
            <p className="field-label">{t('tpChooseRide')}</p>
            <p>{t('tpCarsIn', { city: cityLabel(t, place.city) })}</p>
          </div>
          <span className="sample-price-note">{t('tpPricePerDay')}</span>
        </div>

        {loadError && <div className="passenger-state" role="alert"><p>{t(loadError)}</p><button type="button" className="back-button" onClick={() => setAttempt((n) => n + 1)}>{t('retry')}</button></div>}
        {!loadError && !cars && <p className="passenger-state" role="status">{t('loading')}</p>}
        {cars && preferMissing && carId === prefer?.id && <p className="linked-stay-note" role="status" data-testid="text-linked-car-missing">{t('tpLinkedCarBusy')}</p>}
        {cars && cars.length === 0 && <p className="step-intro" data-testid="text-no-cars">{t(allBooked ? 'tpNoCarsDays' : 'tpNoCars', { city: cityLabel(t, place.city) })}</p>}

        {cars && cars.length > 0 && (
          <div className="car-options" role="radiogroup" aria-label={t('tpChooseRide')}>
            {cars.map((car) => {
              const chosen = String(car.apiId) === carId;
              return (
                <button className={`car-option${chosen ? ' selected' : ''}`} key={String(car.apiId)} type="button" role="radio" aria-checked={chosen}
                  onClick={() => { setCarId(String(car.apiId)); setError(null); }} data-testid={`option-car-${car.apiId}`}>
                  <span className="car-art car-art-photo"><CatalogPhoto src={car.imageUrl} kind="car" alt={t('photoCar', { car: `${car.make ?? ''} ${car.model ?? ''}`.trim() })} sizes="128px" /></span>
                  <span className="car-copy">
                    <strong>{car.make} {car.model}</strong>
                    <span>{car.year ? format.year(car.year) : ''}{car.category ? ` · ${translateCarCategory(car.category, language)}` : ''}</span>
                    <small><UsersRound size={13} />{t('tpSeatsCount', { count: format.number(car.seats ?? 0) })}<i />{car.transmission === 'MANUAL' ? t('tpManual') : t('tpAutomatic')}</small>
                  </span>
                  <span className="car-price">
                    <strong><Money sar={car.price} /></strong>
                    <span>/ {t('tpDayShort')}</span>
                    {chosen && <span className="selected-check"><Check size={13} /></span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="rental-total">
          <div>
            <span className="field-label">{t('tpCarEstimate')}</span>
            <strong data-testid="text-car-estimate">{selectedCar ? <Money sar={estimatedTotal} /> : '—'}</strong>
            <small>{t(days === 1 ? 'tpDay1' : 'tpDays', { count: format.number(days) })}</small>
          </div>
        </div>

        <p className={`form-message car-error${error || problem ? ' visible' : ''}`} role={error || problem ? 'alert' : 'status'} data-testid="status-car-form">{error ? t(error) : problem ? t(problem) : ' '}</p>

        <div className="step-actions">
          <button className="back-button" type="button" onClick={onBack} data-testid="button-back-to-hotel"><ArrowLeft className="rtl:-scale-x-100" size={17} />{t('tpBackToHotel')}</button>
          <div className="hotel-actions-right">
            <button className="back-button" type="button" onClick={onSkip} data-testid="button-skip-car">{t('tpSkipCar')}</button>
            <button className="search-button car-continue" type="submit" disabled={!cars?.length} data-testid="button-review-estimate">
              <span>{t('tpReviewTrip')}</span><ArrowRight className="rtl:-scale-x-100" size={20} />
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
