import { DirArrow } from '@/components/dir-arrow';
import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { Money } from '@/components/money';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import type { FlightOption } from '@/services/flightService';
import { cityLabel, riyadhDay, riyadhTime } from '../trip';
import { rentalDays, type CarPlan } from './car-rental-step';
import type { HotelPlan } from './hotel-stay-step';
import type { ChosenSeat } from './seat-selection-step';
import type { TravelerForm } from './traveler-details-step';

/**
 * One flight of the trip. seats[i] is the seat picked for the i-th traveler who takes a seat (missing: given automatically).
 * estimate is the expected price; exact when every seat was picked (the server calculates the final price).
 */
export type TripLeg = { flight: FlightOption; seats: ChosenSeat[]; travelers: TravelerForm[]; estimate: number; exact: boolean };

type Props = {
  legs: TripLeg[];
  hotel: HotelPlan | null;
  car: CarPlan | null;
  /** Books everything (flights, hotel, car). Returns a message key when the flight booking failed. */
  onBook: () => Promise<TranslationKey | null>;
  onClose: () => void;
};

export const carDays = (car: CarPlan) => rentalDays(car.pickup, car.returnDate);

/**
 * Tariq's summary dialog. "Confirm booking" books the flight(s), the hotel and the car on the API
 * (prices are calculated again on the server, with the same rules). Payment follows on the Ready step.
 */
export default function ConfirmationPopup({ legs, hotel, car, onBook, onClose }: Props) {
  const t = useT();
  const format = useFormat();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, busy]);

  const legTotal = (leg: TripLeg) => leg.estimate;
  const when = (local: string) => (local.length > 10 ? `${format.dayMonth(local.slice(0, 10))} ${local.slice(11, 16)}` : format.dayMonth(local));
  const flightsTotal = legs.reduce((sum, leg) => sum + legTotal(leg), 0);
  const hotelTotal = hotel ? hotel.nightlyRate * hotel.nights : 0;
  const carTotal = car ? car.dailyRate * carDays(car) : 0;
  const group = legs[0] ? partyText(t, format, legs[0].travelers) : '';
  const seatsText = (leg: TripLeg) => {
    const seated = leg.travelers.filter((x) => x.type !== 'INFANT').length;
    const picked = leg.seats.map((seat) => seat.code).join(', ');
    return picked ? (leg.seats.length < seated ? `${picked} + ${t('tpSeatsAutoShort')}` : picked) : t('tpSeatsAutoShort');
  };
  let n = 0;
  const number = () => String(++n).padStart(2, '0');

  const book = async () => {
    setBusy(true);
    setError(null);
    const problem = await onBook();
    if (problem) { setError(problem); setBusy(false); }
  };

  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }} data-testid="overlay-confirmation">
      <section className="confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description" data-testid="dialog-confirmation">
        <button className="dialog-close" ref={closeRef} type="button" aria-label={t('tpCloseSummary')} onClick={onClose} disabled={busy} data-testid="button-close-confirmation"><X size={18} /></button>
        <div className="confirmation-mark" aria-hidden="true"><Check size={22} /></div>
        <p className="dialog-eyebrow">{t('tpSummaryEyebrow')}</p>
        <h2 id="confirmation-title">{t('tpSummaryTitle')}</h2>
        <p className="dialog-intro" id="confirmation-description">{t('tpSummaryIntro')}</p>

        <div className="summary-list">
          {legs.map((leg, index) => (
            <div className="summary-entry" key={leg.flight.id}>
              <span className="summary-icon">{number()}</span>
              <div>
                <strong>{t(legs.length > 1 ? (index === 0 ? 'tpOutboundFlight' : 'tpReturnFlight') : 'tpFlight')} · <bdi dir="ltr">{leg.flight.flightNumber}</bdi></strong>
                <span>{cityLabel(t, leg.flight.from)} <DirArrow /> {cityLabel(t, leg.flight.to)} · <bdi dir="ltr">{seatsText(leg)}</bdi></span>
                <small>{format.date(riyadhDay(leg.flight.departureTime))} · <bdi dir="ltr">{riyadhTime(leg.flight.departureTime)}</bdi> · {group}</small>
              </div>
              <b data-testid={`text-flight-total-${index}`}>{leg.exact ? '' : '≈ '}<Money sar={legTotal(leg)} /></b>
            </div>
          ))}
          {hotel && (
            <div className="summary-entry">
              <span className="summary-icon">{number()}</span>
              <div>
                <strong>{t('tpHotel')} · {hotel.name}</strong>
                <span>{cityLabel(t, hotel.city)} · {format.dayMonth(hotel.checkIn)} <DirArrow /> {format.dayMonth(hotel.checkOut)}</span>
                <small>{t(hotel.nights === 1 ? 'tpNight1' : 'tpNights', { count: format.number(hotel.nights) })}</small>
              </div>
              <b data-testid="text-hotel-estimate"><Money sar={hotelTotal} /></b>
            </div>
          )}
          {car && (
            <div className="summary-entry">
              <span className="summary-icon">{number()}</span>
              <div>
                <strong>{t('tpCar')} · {car.car}</strong>
                <span>{cityLabel(t, car.location)} · <bdi dir="ltr">{when(car.pickup)}</bdi> <DirArrow /> <bdi dir="ltr">{when(car.returnDate)}</bdi></span>
                <small>{t(carDays(car) === 1 ? 'tpDay1' : 'tpDays', { count: format.number(carDays(car)) })}</small>
              </div>
              <b data-testid="text-car-estimate-summary"><Money sar={carTotal} /></b>
            </div>
          )}
        </div>

        <div className="demo-total-row">
          <span>{t('tpTripTotal')}</span>
          <strong data-testid="text-estimated-total"><Money sar={flightsTotal + hotelTotal + carTotal} /></strong>
        </div>
        <p className="summary-plan-note">{t('tpPayOnNextStep')}{legs.some((leg) => !leg.exact) ? ` ${t('tpEstimateNote')}` : ''}</p>

        {error && <p className="summary-error" role="alert">{t(error)}</p>}
        <button className="finish-button" type="button" onClick={() => void book()} disabled={busy} data-testid="button-confirm-booking">
          {busy ? t('pleaseWait') : t('tpConfirmBooking')} <Check size={17} />
        </button>
      </section>
    </div>
  );
}

/** "2 adults · 1 child · 1 infant". */
export function partyText(t: ReturnType<typeof useT>, format: ReturnType<typeof useFormat>, travelers: TravelerForm[]): string {
  const count = (type: TravelerForm['type']) => travelers.filter((x) => x.type === type).length;
  const parts: string[] = [];
  const adults = count('ADULT'), children = count('CHILD'), infants = count('INFANT');
  if (adults) parts.push(t(adults === 1 ? 'tpAdults1' : 'tpAdultsN', { count: format.number(adults) }));
  if (children) parts.push(t(children === 1 ? 'tpChildren1' : 'tpChildrenN', { count: format.number(children) }));
  if (infants) parts.push(t(infants === 1 ? 'tpInfants1' : 'tpInfantsN', { count: format.number(infants) }));
  return parts.join(' · ');
}
