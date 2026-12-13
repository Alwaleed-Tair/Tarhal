import { CatalogPhoto } from '@/components/catalog-photo';
import { DirArrow } from '@/components/dir-arrow';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BedDouble, CalendarDays, Check, MapPin, Minus, Plus, Star } from 'lucide-react';
import { Dropdown } from '@/components/dropdown';
import { Money } from '@/components/money';
import type { ResourceRow } from '@/data/demoData';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { hotelService } from '@/services/hotelService';
import { addDays, cityLabel, errorKey } from '../trip';

// Same limit as POST /api/hotel-bookings.
const MAX_NIGHTS = 30;

export type HotelPlan = { hotelId: string; city: string; name: string; rating: number; nightlyRate: number; nights: number; checkIn: string; checkOut: string; guests: number; imageUrl?: string };

function HotelPhoto({ src, name }: { src: string; name: string }) {
  const t = useT();
  return <span className="hotel-photo"><CatalogPhoto src={src} kind="hotel" alt={t('photoHotel', { name })} sizes="(max-width: 700px) 92vw, 260px" /></span>;
}

type Props = {
  /** Cities near the arrival airport (Dammam also offers Khobar). */
  cities: string[];
  /** First possible night: the day the outbound flight lands. */
  firstDay: string;
  /** Round trip: the day of the flight home. The stay must end by then. */
  lastDay: string | null;
  guests: number;
  initial?: HotelPlan | null;
  /** A hotel picked in the assistant: selected when it is in this trip's city. */
  prefer?: { id: string; city: string } | null;
  onBack: () => void;
  onSkip: () => void;
  onComplete: (plan: HotelPlan) => void;
};
const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * Tariq's hotel step on the real hotels of GET /api/hotels?city= (the destination city). The hotel is booked with
 * POST /api/hotel-bookings when the traveler confirms the trip; the server calculates the same total.
 */
export default function HotelStayStep({ cities, firstDay, lastDay, guests, initial = null, prefer = null, onBack, onSkip, onComplete }: Props) {
  const t = useT();
  const format = useFormat();
  const [city, setCity] = useState(() => (initial && cities.includes(initial.city) ? initial.city : prefer && cities.includes(prefer.city) ? prefer.city : cities[0]));
  // The stay fits inside the trip: from the landing day, and back by the day of the flight home.
  const [checkIn, setCheckIn] = useState(() => (initial && initial.checkIn >= firstDay && (!lastDay || initial.checkIn < lastDay) ? initial.checkIn : firstDay));
  const maxNights = lastDay ? Math.max(1, Math.min(MAX_NIGHTS, nightsBetween(checkIn, lastDay))) : MAX_NIGHTS;
  const lastCheckIn = lastDay ? addDays(lastDay, -1) : undefined;
  const [hotels, setHotels] = useState<ResourceRow[] | null>(null);
  const [loadError, setLoadError] = useState<TranslationKey | null>(null);
  const [nights, setNights] = useState(() => initial?.nights ?? (lastDay ? Math.max(1, Math.min(MAX_NIGHTS, nightsBetween(firstDay, lastDay))) : 1));
  const stayNights = Math.min(nights, maxNights);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [preferMissing, setPreferMissing] = useState(false);

  useEffect(() => {
    let live = true;
    setHotels(null);
    setLoadError(null);
    const wantedId = initial?.hotelId ?? (prefer && prefer.city === city ? prefer.id : null);
    // With a hotel to select, load more so it is found, then show it first.
    hotelService.list({ page: 1, pageSize: wantedId ? 50 : 6, city })
      .then(({ rows: all }) => {
        if (!live) return;
        const found = wantedId ? all.find((row) => String(row.apiId) === wantedId) : undefined;
        const rows = found ? [found, ...all.filter((row) => row !== found)].slice(0, 6) : all.slice(0, 6);
        setPreferMissing(Boolean(wantedId) && !initial && !found);
        setHotels(rows);
        // Coming back to this step keeps the hotel chosen before; a hotel from the assistant is chosen already.
        if (found) setSelected(0);
      })
      .catch((err) => { if (live) setLoadError(errorKey(err)); });
    return () => { live = false; };
  }, [city, attempt]);

  const checkOut = useMemo(() => addDays(checkIn, stayNights), [checkIn, stayNights]);
  const chosen = selected !== null && hotels ? hotels[selected] : null;
  const total = chosen ? chosen.price * stayNights : 0;
  const nightsLabel = (n: number) => t(n === 1 ? 'tpNight1' : 'tpNights', { count: format.number(n) });
  const changeNights = (value: number) => { setNights(Math.min(maxNights, Math.max(1, value))); setError(null); };
  const changeCheckIn = (value: string) => {
    if (!value) return;
    const day = value < firstDay ? firstDay : lastCheckIn && value > lastCheckIn ? lastCheckIn : value;
    setCheckIn(day);
    setError(null);
  };
  const place = cityLabel(t, city);

  const onContinue = () => {
    if (!chosen) { setError('tpChooseHotel'); return; }
    onComplete({ hotelId: String(chosen.apiId), city, name: chosen.id, rating: chosen.rating ?? 0, nightlyRate: chosen.price, nights: stayNights, checkIn, checkOut, guests, imageUrl: chosen.imageUrl });
  };

  // Same-day round trip: no night at the destination, so no hotel to book.
  if (lastDay && lastDay <= firstDay) {
    return (
      <section className="step-panel hotel-step" aria-labelledby="hotel-step-title" data-testid="panel-hotel-selection">
        <div className="step-heading">
          <div>
            <p className="step-kicker"><span className="step-kicker-mark"><BedDouble size={15} /></span>{t('tpHotelKicker')}</p>
            <h2 id="hotel-step-title">{t('tpHotelTitle', { city: place })}</h2>
            <p className="step-intro" data-testid="text-no-hotel-nights">{t('tpNoHotelNights')}</p>
          </div>
        </div>
        <div className="step-actions">
          <button className="back-button" type="button" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" size={17} /> {t('tpBackToTravelers')}</button>
          <button className="search-button car-continue" type="button" onClick={onSkip} data-testid="button-skip-hotel">
            <span>{t('tpContinueCar')}</span><ArrowRight className="rtl:-scale-x-100" size={20} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="step-panel hotel-step" aria-labelledby="hotel-step-title" data-testid="panel-hotel-selection">
      <div className="step-heading">
        <div>
          <p className="step-kicker"><span className="step-kicker-mark"><BedDouble size={15} /></span>{t('tpHotelKicker')}</p>
          <h2 id="hotel-step-title">{t('tpHotelTitle', { city: place })}</h2>
          <p className="step-intro">{t('tpHotelIntro')}</p>
        </div>
      </div>

      <div className="hotel-nights-bar">
        {cities.length > 1 && (
          <div className="rental-field location-field">
            <span className="field-label" id="hotel-city-label">{t('tpHotelCity')}</span>
            <span className="rental-input-wrap">
              <MapPin size={17} aria-hidden="true" />
              <Dropdown variant="inline" labelledBy="hotel-city-label" label={t('tpHotelCity')} value={city} onChange={(value) => { setCity(value); setSelected(null); setError(null); }}
                testId="select-hotel-city" options={cities.map((option) => ({ value: option, label: cityLabel(t, option) }))} />
            </span>
          </div>
        )}
        <label className="rental-field">
          <span className="field-label">{t('tpCheckIn')}</span>
          <span className="rental-input-wrap">
            <CalendarDays size={17} aria-hidden="true" />
            <input type="date" dir="ltr" value={checkIn} min={firstDay} max={lastCheckIn} onChange={(event) => changeCheckIn(event.target.value)} data-testid="input-hotel-checkin" aria-label={t('tpCheckIn')} />
          </span>
        </label>
        <div>
          <span className="field-label">{t('tpNightsLabel')}</span>
          <div className="hotel-stepper">
            <button type="button" aria-label={t('tpFewerNights')} disabled={stayNights <= 1} onClick={() => changeNights(stayNights - 1)}><Minus size={14} /></button>
            <strong aria-live="polite" data-testid="text-hotel-nights">{format.number(stayNights)}</strong>
            <button type="button" aria-label={t('tpMoreNights')} disabled={stayNights >= maxNights} onClick={() => changeNights(stayNights + 1)}><Plus size={14} /></button>
          </div>
        </div>
        <div className="hotel-dates">
          <span className="field-label">{t('tpYourStay')}</span>
          <strong>{format.dayMonth(checkIn)} <DirArrow /> {format.dayMonth(checkOut)}</strong>
          {lastDay && <small>{t('tpStayWithinTrip', { day: format.dayMonth(lastDay) })}</small>}
        </div>
      </div>

      <div className="car-choice-heading">
        <div>
          <p className="field-label">{t('tpChooseYourHotel')}</p>
          <p>{t('tpHotelsIn', { city: place })}</p>
        </div>
        <span className="sample-price-note">{t('tpPricePerNight')}</span>
      </div>

      {loadError && <div className="passenger-state" role="alert"><p>{t(loadError)}</p><button type="button" className="back-button" onClick={() => setAttempt((n) => n + 1)}>{t('retry')}</button></div>}
      {hotels && preferMissing && <p className="linked-stay-note" role="status">{t('tpLinkedHotelGone')}</p>}
      {!loadError && !hotels && <p className="passenger-state" role="status">{t('loading')}</p>}
      {hotels && hotels.length === 0 && <p className="step-intro" data-testid="text-no-hotels">{t('tpNoHotels', { city: place })}</p>}

      {hotels && hotels.length > 0 && (
        <div className="hotel-grid" role="radiogroup" aria-label={t('tpHotelsIn', { city: place })}>
          {hotels.map((hotel, index) => {
            const isChosen = selected === index;
            return (
              <button key={String(hotel.apiId ?? hotel.id)} type="button" role="radio" aria-checked={isChosen} className={`hotel-card${isChosen ? ' selected' : ''}`}
                onClick={() => { setSelected(index); setError(null); }} data-testid={`option-hotel-${index + 1}`}>
                <HotelPhoto src={hotel.imageUrl ?? ''} name={hotel.id} />
                <span className="hotel-body">
                  <span className="hotel-name-row">
                    <strong>{hotel.id}</strong>
                    {hotel.rating ? <span className="hotel-rating"><Star size={11} /> {format.rating(hotel.rating)}</span> : null}
                  </span>
                  <span className="hotel-price"><strong><Money sar={hotel.price} /></strong> / {t('tpNightShort')}</span>
                  <small><Money sar={hotel.price * stayNights} /> · {nightsLabel(stayNights)}</small>
                </span>
                {isChosen && <span className="hotel-check"><Check size={13} /></span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="hotel-total">
        <div>
          <span className="field-label">{t('tpHotelEstimate')}</span>
          <strong data-testid="text-hotel-total">{chosen ? <Money sar={total} /> : '—'}</strong>
          <small>{chosen ? `${chosen.id} · ${nightsLabel(stayNights)}` : t('tpSelectHotelTotal')}</small>
        </div>
      </div>

      <p className={`form-message hotel-error${error ? ' visible' : ''}`} role={error ? 'alert' : 'status'}>{error ? t(error) : ' '}</p>

      <div className="step-actions">
        <button className="back-button" type="button" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" size={17} /> {t('tpBackToTravelers')}</button>
        <div className="hotel-actions-right">
          <button className="back-button" type="button" onClick={onSkip} data-testid="button-skip-hotel">{t('tpSkipHotel')}</button>
          <button className="search-button car-continue" type="button" onClick={onContinue} disabled={!hotels?.length} data-testid="button-continue-to-car-from-hotel">
            <span>{t('tpContinueCar')}</span><ArrowRight className="rtl:-scale-x-100" size={20} />
          </button>
        </div>
      </div>
    </section>
  );
}
