import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { ArrowLeft, Baby, Plane, Printer, ShieldCheck, UserRound } from 'lucide-react';
import { Link, useLocation, useParams } from 'wouter';
import { Money } from '@/components/money';
import { routes } from '@/config/routes';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { withNext } from '@/lib/next-path';
import { qrMatrix, qrPath } from '@/lib/qr';
import { httpStatus } from '@/services/api';
import { bookingService, type MyBooking } from '@/services/bookingService';
import { useAuth } from '@/store/authStore';
import { useDemoState } from '@/store/demoStore';
import { bookingReference } from './components/boarding-pass';
import { FrameHeader } from './components/frame-header';
import { PassengerShell } from './components/passenger-shell';
import Sidebar from './components/passenger-sidebar';
import { cityLabel, durationMinutes, errorKey, riyadhDay, riyadhTime } from './trip';

const CLASS_KEY: Record<string, TranslationKey> = { ECONOMY: 'ticketECONOMY', BUSINESS: 'ticketBUSINESS', FIRST: 'ticketFIRST' };
const TYPE_KEY: Record<string, TranslationKey> = { ADULT: 'tpAdult', CHILD: 'tpChild', INFANT: 'tpInfant' };

/** Demo e-ticket number per traveler, made from the booking id: "065-1234567890". Not a real ticket. */
function ticketNumber(id: string, index: number): string {
  const digits = id.replace(/[^0-9a-f]/gi, '').split('').map((c) => parseInt(c, 16) % 10).join('');
  return `065-${(digits + '0000000000').slice(index, index + 10)}`;
}

/** Bars of the demo barcode, from the reference (decoration: the QR code is the one that opens this page). */
function barcodeBars(text: string): number[] {
  const bars: number[] = [];
  for (const char of text) {
    const code = char.charCodeAt(0);
    for (let bit = 0; bit < 6; bit++) bars.push(((code >> bit) & 1) + 1);
  }
  return bars;
}

/**
 * E-ticket page of one flight booking (GET /api/bookings/:id, the traveler's own bookings only).
 * The boarding pass QR code points here. It is a demo ticket: the payment and the ticket numbers are simulated.
 */
export default function Ticket() {
  const t = useT();
  const format = useFormat();
  const { language } = useDemoState().settings;
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { id = '' } = useParams<{ id: string }>();
  const [booking, setBooking] = useState<MyBooking | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);

  useEffect(() => {
    if (!user) { setLocation(withNext(routes.login, location), { replace: true }); return; }
    let live = true;
    bookingService.get(id)
      .then((b) => { if (live) setBooking(b); })
      .catch((err) => { if (live) setError(httpStatus(err) === 404 ? 'tpTicketNotFound' : errorKey(err)); });
    return () => { live = false; };
  }, [id, user, location, setLocation]);

  const reference = bookingReference(id);
  const qr = useMemo(() => qrPath(qrMatrix(typeof window === 'undefined' ? id : window.location.href)), [id]);
  const bars = useMemo(() => barcodeBars(`TARHAL${reference}`), [reference]);
  const status = booking ? (!booking.active ? 'tpTicketCancelled' : booking.paymentStatus === 'PAID' ? 'tpTicketIssued' : 'tpTicketPending') : null;

  return (
    <PassengerShell>
      <div className="city-guide-page tframe">
        <FrameHeader />
        <div className="city-guide-layout">
          <Sidebar />
          <main className="city-guide-main tframe-content e-ticket-page" data-frame="content">
            <Link className="city-guide-back-link" href={routes.passenger.bookings}><ArrowLeft className="rtl:-scale-x-100" size={16} />{t('tpNavBookings')}</Link>
            {error && <section className="passenger-state" role="alert" data-testid="ticket-error"><p>{t(error)}</p></section>}
            {!error && !booking && <p className="passenger-state" role="status">{t('loading')}</p>}
            {booking && (
              <article className="e-ticket" data-testid="e-ticket">
                <header className="e-ticket-head">
                  <div>
                    <p className="e-ticket-kicker"><Plane size={14} aria-hidden="true" /> {t('tpETicket')}</p>
                    <h1>{cityLabel(t, booking.flight.from)} <span aria-hidden="true" className="ticket-route-arrow">→</span> {cityLabel(t, booking.flight.to)}</h1>
                    <p>{(language === 'ar' ? booking.flight.airlineAr : booking.flight.airline) || t('tpAirlineUnknown')} · <bdi dir="ltr">{booking.flight.flightNumber}</bdi></p>
                  </div>
                  <span className={`e-ticket-status${booking.active ? (booking.paymentStatus === 'PAID' ? ' is-issued' : '') : ' is-cancelled'}`} data-testid="ticket-status">{status && t(status)}</span>
                </header>

                <div className="e-ticket-route">
                  <div><small>{t('tpFrom')}</small><strong dir="ltr">{booking.flight.from}</strong><span>{cityLabel(t, booking.flight.from)}</span><b dir="ltr">{riyadhTime(booking.flight.departureTime)}</b><span>{format.date(riyadhDay(booking.flight.departureTime))}</span></div>
                  <div className="e-ticket-line" aria-hidden="true"><span /><Plane size={18} className="rtl:-scale-x-100" /><span /><small>{t('tpDuration', { h: format.number(Math.floor(durationMinutes(booking.flight.departureTime, booking.flight.arrivalTime) / 60)), m: format.number(durationMinutes(booking.flight.departureTime, booking.flight.arrivalTime) % 60) })}</small></div>
                  <div><small>{t('tpTo')}</small><strong dir="ltr">{booking.flight.to}</strong><span>{cityLabel(t, booking.flight.to)}</span><b dir="ltr">{riyadhTime(booking.flight.arrivalTime)}</b><span>{format.date(riyadhDay(booking.flight.arrivalTime))}</span></div>
                </div>

                <dl className="e-ticket-facts">
                  <div><dt>{t('tpBookingRef')}</dt><dd dir="ltr" data-testid="ticket-reference">{reference}</dd></div>
                  <div><dt>{t('tpBookedOnLabel')}</dt><dd>{format.date(booking.createdAt)}</dd></div>
                  <div><dt>{t('tpTripTotal')}</dt><dd><Money sar={booking.totalPrice} /></dd></div>
                  <div><dt>{t('tpBaggage')}</dt><dd>{t('tpBaggageAllowance')}</dd></div>
                </dl>

                <table className="e-ticket-table">
                  <thead><tr><th>{t('tpPassenger')}</th><th>{t('tpPassengerType')}</th><th>{t('seat')}</th><th>{t('tpClass')}</th><th>{t('tpTicketNumber')}</th></tr></thead>
                  <tbody>
                    {booking.travelers.map((traveler, index) => (
                      <tr key={index} data-testid="ticket-traveler">
                        <td>{traveler.passengerType === 'INFANT' ? <Baby size={14} aria-hidden="true" /> : <UserRound size={14} aria-hidden="true" />} {traveler.fullName}</td>
                        <td>{t(TYPE_KEY[traveler.passengerType] ?? 'tpAdult')}</td>
                        <td dir={traveler.seatCode ? 'ltr' : undefined}>{traveler.seatCode || t('tpOnLap')}</td>
                        <td>{CLASS_KEY[traveler.ticketClass] ? t(CLASS_KEY[traveler.ticketClass]) : '—'}</td>
                        <td dir="ltr">{ticketNumber(booking.id, index)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <footer className="e-ticket-foot">
                  <svg className="e-ticket-qr" viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={t('tpQrLabel', { reference })} shapeRendering="crispEdges">
                    <rect width={qr.size} height={qr.size} fill="#ffffff" /><path d={qr.d} fill="#10263d" />
                  </svg>
                  <div className="e-ticket-barcode" aria-hidden="true">
                    <svg viewBox={`0 0 ${bars.reduce((sum, w) => sum + w + 1, 0)} 40`} preserveAspectRatio="none">
                      {bars.reduce<{ x: number; el: ReactElement[] }>((acc, w, i) => ({ x: acc.x + w + 1, el: [...acc.el, <rect key={i} x={acc.x} width={w} height={40} fill="#10263d" />] }), { x: 0, el: [] }).el}
                    </svg>
                    <span dir="ltr">TARHAL {reference}</span>
                  </div>
                  <p className="e-ticket-demo"><ShieldCheck size={14} aria-hidden="true" /> {t('tpDemoTicketNote')}</p>
                  <button type="button" className="restart-button" onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> {t('tpPrintTicket')}</button>
                </footer>
              </article>
            )}
          </main>
        </div>
      </div>
    </PassengerShell>
  );
}
