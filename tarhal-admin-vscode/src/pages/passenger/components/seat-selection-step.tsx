import { DirArrow } from '@/components/dir-arrow';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Armchair, ArrowLeft, ArrowRight, Check, Plane, PlaneLanding, PlaneTakeoff, Shuffle } from 'lucide-react';
import { Money } from '@/components/money';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { flightService, type FlightDetails, type FlightOption, type Seat, type TicketClass } from '@/services/flightService';
import { cityLabel, errorKey, riyadhDay, riyadhTime } from '../trip';

const CLASS_KEY: Record<TicketClass, TranslationKey> = { ECONOMY: 'ticketECONOMY', BUSINESS: 'ticketBUSINESS', FIRST: 'ticketFIRST' };

/** "12C" -> row 12, letter C. Seats are drawn row by row, with the aisle in the middle of each row. */
function seatRows(seats: Seat[]) {
  const rows = new Map<number, Seat[]>();
  for (const seat of seats) {
    const match = seat.code.match(/^(\d+)([A-Z]+)$/i);
    const row = match ? Number(match[1]) : 0;
    rows.set(row, [...(rows.get(row) ?? []), seat]);
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([row, list]) => ({ row, seats: list.sort((a, b) => a.code.localeCompare(b.code)) }));
}

export type ChosenSeat = { id: string; code: string; ticketClass: TicketClass; price: number };

type Props = {
  flight: FlightOption;
  /** Names of the travelers who take a seat (infants sit on a lap), in order: seat 1 is theirs, and so on. */
  names: string[];
  cabinClass: TicketClass;
  initialSeatIds: string[];
  /** Why the traveler is back on the seat map (the hold ran out, or a seat was taken). */
  notice?: TranslationKey | null;
  /** Round trip: which flight this seat map is for. */
  leg?: 'outbound' | 'return' | null;
  onBack: () => void;
  /**
   * Called with the seats picked: any number up to one per traveler. Travelers without a seat get one automatically when
   * the trip is booked; an empty list skips choosing. The parent holds the picked seats (POST /api/flights/:id/hold).
   */
  onComplete: (seats: ChosenSeat[]) => Promise<TranslationKey | null>;
};

/** Tariq's seat step, on the real seat map of GET /api/flights/:id. Only free seats of the chosen class can be picked. */
export default function SeatSelectionStep({ flight, names, cabinClass, initialSeatIds, notice = null, leg = null, onBack, onComplete }: Props) {
  const t = useT();
  const format = useFormat();
  const [details, setDetails] = useState<FlightDetails | null>(null);
  const [loadError, setLoadError] = useState<TranslationKey | null>(null);
  const [selected, setSelected] = useState<string[]>(initialSeatIds);
  const [message, setMessage] = useState<TranslationKey | null>(notice);
  const [busy, setBusy] = useState(false);
  const passengers = names.length;

  // The API says whether a seat is free and whether this traveler holds it (heldByMe); never who else does.
  const canPick = useCallback((seat: Seat) => seat.free || seat.heldByMe, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await flightService.getById(flight.id);
      setDetails(next);
      // Seats that were taken meanwhile drop out of the selection.
      setSelected((current) => current.filter((id) => next.seats.some((seat) => seat.id === id && canPick(seat))));
    } catch (error) {
      setLoadError(errorKey(error));
    }
  }, [flight.id, canPick]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => seatRows(details?.seats ?? []), [details]);
  const seatById = useMemo(() => new Map((details?.seats ?? []).map((seat) => [seat.id, seat])), [details]);
  const chosen: ChosenSeat[] = selected.map((id) => seatById.get(id)).filter((seat): seat is Seat => Boolean(seat))
    .map((seat) => ({ id: seat.id, code: seat.code, ticketClass: seat.ticketClass, price: flight.basePrice * seat.priceMultiplier }));
  const total = chosen.reduce((sum, seat) => sum + seat.price, 0);
  const freeInClass = (details?.seats ?? []).filter((seat) => canPick(seat) && seat.ticketClass === cabinClass).length;

  const toggleSeat = (seat: Seat) => {
    setMessage(null);
    if (selected.includes(seat.id)) { setSelected(selected.filter((id) => id !== seat.id)); return; }
    if (selected.length >= passengers) { setMessage(passengers === 1 ? 'tpSeatLimit1' : 'tpSeatLimit'); return; }
    setSelected([...selected, seat.id]);
  };

  const continueNext = async (list: ChosenSeat[]) => {
    setBusy(true);
    const problem = await onComplete(list);
    setBusy(false);
    if (problem) { setMessage(problem); void load(); }
  };

  const seatButton = (seat: Seat) => {
    const isSelected = selected.includes(seat.id);
    const otherClass = seat.ticketClass !== cabinClass;
    const pickable = canPick(seat);
    const usable = pickable && !otherClass;
    const state = isSelected ? t('tpSeatSelected') : !pickable ? t('tpSeatTaken') : otherClass ? t(CLASS_KEY[seat.ticketClass]) : t('tpSeatAvailable');
    return (
      <button
        className={`seat-button${usable ? ' available' : ' occupied'}${isSelected ? ' selected' : ''}${otherClass && pickable ? ' other-class' : ''}`}
        key={seat.id}
        type="button"
        disabled={!usable && !isSelected}
        aria-label={`${t('seat')} ${seat.code}, ${state}`}
        aria-pressed={isSelected}
        title={`${seat.code} · ${state}`}
        onClick={() => toggleSeat(seat)}
        data-testid={`seat-${seat.code}`}
      >
        <Armchair size={17} aria-hidden="true" />
      </button>
    );
  };

  const needText = t('tpSeatOptionalPrompt');
  const LegIcon = leg === 'return' ? PlaneLanding : PlaneTakeoff;

  return (
    <section className="step-panel seat-step" aria-labelledby="seat-step-title" data-testid="panel-seat-selection">
      <div className="step-heading">
        <div>
          <p className="step-kicker"><span className="step-kicker-mark"><Armchair size={15} /></span>{t('tpSeatKicker')}{leg && <> · {t(leg === 'outbound' ? 'tpOutboundFlight' : 'tpReturnFlight')}</>}</p>
          <h2 id="seat-step-title">{t('tpSeatTitle')}</h2>
          <p className="step-intro">{t('tpSeatIntro', { cabin: t(CLASS_KEY[cabinClass]) })}</p>
        </div>
        <div className="flight-chip">
          <span><bdi dir="ltr">{flight.flightNumber}</bdi></span>
          <ArrowRight className="rtl:-scale-x-100" size={14} />
          <span>{cityLabel(t, flight.from)} <DirArrow /> {cityLabel(t, flight.to)}</span>
        </div>
      </div>

      {/* Which flight this seat map is for, impossible to miss on a round trip. */}
      <div className={`seat-leg-banner${leg === 'return' ? ' is-return' : ''}`} data-testid="seat-leg-banner">
        <span className="seat-leg-icon"><LegIcon size={20} aria-hidden="true" /></span>
        <div>
          <strong>{t(leg === 'return' ? 'tpSeatsForReturn' : leg === 'outbound' ? 'tpSeatsForOutbound' : 'tpSeatsForFlight')}</strong>
          <span>{cityLabel(t, flight.from)} <DirArrow /> {cityLabel(t, flight.to)} · {format.date(riyadhDay(flight.departureTime))} · <bdi dir="ltr">{riyadhTime(flight.departureTime)}</bdi> · <bdi dir="ltr">{flight.flightNumber}</bdi></span>
        </div>
        {leg && <span className="seat-leg-step">{t('tpLegOf', { n: format.number(leg === 'return' ? 2 : 1), count: format.number(2) })}</span>}
      </div>

      {loadError ? (
        <div className="passenger-state" role="alert">
          <p>{t(loadError)}</p>
          <button type="button" className="back-button" onClick={() => void load()}>{t('retry')}</button>
        </div>
      ) : !details ? (
        <p className="passenger-state" role="status">{t('tpLoadingSeats')}</p>
      ) : (
        <div className="seat-map-layout">
          <div className="seat-map-card">
            <div className="seat-map-topline">
              <span><Plane size={14} /> {t('tpFrontOfCabin')}</span>
              <div className="seat-legend" aria-label={t('tpSeatLegend')}>
                <span><i className="seat-legend-dot available" /> {t('tpSeatAvailable')}</span>
                <span><i className="seat-legend-dot occupied" /> {t('tpSeatTakenOrOther')}</span>
                <span><i className="seat-legend-dot selected" /> {t('tpSeatSelected')}</span>
              </div>
            </div>

            <div className="seat-grid" role="group" aria-label={t('tpChooseSeats')} dir="ltr">
              {rows.map(({ row, seats }) => {
                const half = Math.ceil(seats.length / 2);
                return (
                  <div className="seat-grid-row" key={row}>
                    <span className="seat-row-label">{row}</span>
                    {seats.slice(0, half).map(seatButton)}
                    <span className="seat-aisle" aria-hidden="true" />
                    {seats.slice(half).map(seatButton)}
                  </div>
                );
              })}
            </div>
            {freeInClass < passengers && <p className="passenger-note" role="status">{t('tpNotEnoughInClass', { cabin: t(CLASS_KEY[cabinClass]) })}</p>}
          </div>

          <aside className="seat-selection-summary" aria-live="polite">
            <span className="field-label">{t('tpYourSeats')}</span>
            <strong>{format.number(chosen.length)} <span>{t('tpOf')}</span> {format.number(passengers)}</strong>
            <p>{needText}</p>
            <ol className="seat-traveler-list">
              {names.map((name, index) => (
                <li key={index} className={chosen[index] ? 'has-seat' : ''}>
                  <span className="seat-traveler-name">{name}</span>
                  {chosen[index]
                    ? <span className="seat-selected-chip"><Check size={12} /> <bdi dir="ltr">{chosen[index].code}</bdi> · <Money sar={chosen[index].price} /></span>
                    : <span className="seat-none-selected">{t('tpSeatAuto')}</span>}
                </li>
              ))}
            </ol>
            {chosen.length > 0 && <p className="passenger-seat-total">{t('tpSeatsTotal')}: <strong><Money sar={total} /></strong></p>}
          </aside>
        </div>
      )}

      <p className={`form-message seat-message${message ? ' visible' : ''}`} role={message ? 'alert' : 'status'}>
        {message ? t(message, { count: format.number(passengers) }) : chosen.length > 0 && chosen.length < passengers ? t('tpSeatRestAuto') : ' '}
      </p>

      <div className="step-actions">
        <button className="back-button" type="button" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" size={17} /> {t(leg === 'return' ? 'tpBackToOutboundSeats' : 'tpBackToTravelers')}</button>
        <div className="hotel-actions-right">
          <button className="back-button" type="button" disabled={busy} onClick={() => void continueNext([])} data-testid="button-skip-seats">
            <Shuffle size={15} aria-hidden="true" /> {t('tpSkipSeats')}
          </button>
          <button className="search-button car-continue" type="button" disabled={chosen.length === 0 || busy} onClick={() => void continueNext(chosen)} data-testid="button-continue-seats">
            <span>{busy ? t('pleaseWait') : t(leg === 'outbound' ? 'tpContinueReturnSeats' : 'tpContinueHotel')}</span><ArrowRight className="rtl:-scale-x-100" size={20} />
          </button>
        </div>
      </div>
    </section>
  );
}
