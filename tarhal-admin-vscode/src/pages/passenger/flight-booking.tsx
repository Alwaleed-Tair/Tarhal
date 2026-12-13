import { FrameHeader } from './components/frame-header';
import { useCallback, useEffect, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ArrowLeftRight, ArrowRight, Armchair, BedDouble, CalendarDays, CarFront, Check, ChevronDown, Minus, Plane, Plus, Sparkles, UsersRound, X } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import { Money } from '@/components/money';
import { routes } from '@/config/routes';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { errorCode, httpStatus } from '@/services/api';
import { bookingService } from '@/services/bookingService';
import { flightService, type FlightOption, type TicketClass } from '@/services/flightService';
import { tripService } from '@/services/tripService';
import { logout, useAuth } from '@/store/authStore';
import { useDemoState } from '@/store/demoStore';
import CarRentalStep, { type CarPlace, type CarPlan } from './components/car-rental-step';
import ConfirmationPopup, { partyText, type TripLeg } from './components/confirmation-popup';
import { HoldTimer } from './components/hold-timer';
import HotelStayStep, { type HotelPlan } from './components/hotel-stay-step';
import { PassengerShell } from './components/passenger-shell';
import SeatSelectionStep, { type ChosenSeat } from './components/seat-selection-step';
import Sidebar from './components/passenger-sidebar';
import TravelerDetailsStep, { type TravelerForm } from './components/traveler-details-step';
import TripReady, { type TripItem } from './components/trip-ready';
import {
  addDays, addMinutes, AIRPORT, AIRPORT_CITY, airportCityFor, ceilHalfHour, cityLabel, DRAFT_KEY, durationMinutes, errorKey, FARE_SHARE, MAX_TRAVELERS,
  partySize, partyTypes, passengerTypeOn, riyadhDateTime, riyadhDay, riyadhTime, riyadhToday, seatCount, servedCities, TRIP_CITIES, type Party, type TripCity,
} from './trip';

type Stage = 'flight' | 'travelers' | 'seat' | 'hotel' | 'car' | 'complete';
type TripType = 'oneWay' | 'roundTrip' | 'multiCity';
/** passengers = travelers who need a seat (adults and children); party has the three age groups. */
type Search = { from: TripCity; to: TripCity; departure: string; returnDate: string | null; passengers: number; party: Party; cabinClass: TicketClass };
type Results = { status: 'loading' } | { status: 'error'; message: TranslationKey } | { status: 'ready'; outbound: FlightOption[]; back: FlightOption[] | null };
/** What survives the trip to the login page and back (sessionStorage): the search and the chosen flights. */
/** Shortest stay at the destination on a same-day round trip. */
const MIN_TURNAROUND_MS = 2 * 60 * 60 * 1000;
type Draft = { search: Search; flight: FlightOption; returnFlight: FlightOption | null };

const modes: { id: 'flight' | 'seat' | 'hotel' | 'car'; icon: typeof Plane; label: TranslationKey; badge?: TranslationKey }[] = [
  { id: 'flight', icon: Plane, label: 'tpModeFlight' },
  { id: 'seat', icon: Armchair, label: 'tpModeSeat', badge: 'tpNext' },
  { id: 'hotel', icon: BedDouble, label: 'tpModeHotel', badge: 'tpLater' },
  { id: 'car', icon: CarFront, label: 'tpModeCar', badge: 'tpLater' },
];
// The database has these three ticket classes ("Premium economy" does not exist). Multi-city has no API.
const TRIP_TYPES: { id: TripType; label: TranslationKey; soon: boolean }[] = [
  { id: 'oneWay', label: 'tpOneWay', soon: false },
  { id: 'roundTrip', label: 'tpRoundTrip', soon: false },
  { id: 'multiCity', label: 'tpMultiCity', soon: true },
];
const CABINS: { id: TicketClass; label: TranslationKey }[] = [
  { id: 'ECONOMY', label: 'ticketECONOMY' }, { id: 'BUSINESS', label: 'ticketBUSINESS' }, { id: 'FIRST', label: 'ticketFIRST' },
];
const PARTY_ROWS: { key: keyof Party; label: TranslationKey; caption: TranslationKey }[] = [
  { key: 'adults', label: 'tpAdultsLabel', caption: 'tpAdultAges' },
  { key: 'children', label: 'tpChildrenLabel', caption: 'tpChildAges' },
  { key: 'infants', label: 'tpInfantsLabel', caption: 'tpInfantAges' },
];

function readDraft(): Draft | null {
  try { const raw = sessionStorage.getItem(DRAFT_KEY); const draft = raw ? (JSON.parse(raw) as Draft) : null; return draft?.search?.party ? draft : null; } catch { return null; }
}
function saveDraft(draft: Draft | null) {
  try { if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage unavailable: the traveler searches again after logging in */ }
}

/**
 * Tariq's booking page on the real API:
 * search (GET /api/flights/search, one way or round trip, adults/children/infants) -> travelers -> seats for each flight
 * (optional; GET /api/flights/:id, hold with POST /api/flights/:id/hold) -> hotel and car within the trip -> confirm
 * (POST /api/bookings per flight, then /api/hotel-bookings and /api/car-rentals together) -> Ready: simulated payment and boarding passes.
 * ?flight=<id> (from the assistant's flight cards) fills the search with that flight and shows it first.
 */
export default function FlightBooking() {
  const t = useT();
  const format = useFormat();
  const { language } = useDemoState().settings;
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const query = useSearch();

  const [stage, setStage] = useState<Stage>('flight');
  const [tripType, setTripType] = useState<TripType>('oneWay');
  const [party, setParty] = useState<Party>({ adults: 1, children: 0, infants: 0 });
  const [cabinClass, setCabinClass] = useState<TicketClass>('ECONOMY');
  // His defaults: Riyadh to Dammam, a week from today, back a week later.
  const [from, setFrom] = useState<TripCity>('Riyadh');
  const [to, setTo] = useState<TripCity>('Dammam');
  const [openCityPicker, setOpenCityPicker] = useState<'' | 'from' | 'to'>('');
  const [departure, setDeparture] = useState(() => addDays(riyadhToday(), 7));
  const [returnDate, setReturnDate] = useState(() => addDays(riyadhToday(), 14));
  const [openPopover, setOpenPopover] = useState<'' | 'trip' | 'passengers' | 'class'>('');
  const [message, setMessage] = useState<TranslationKey | null>(null);
  const [search, setSearch] = useState<Search | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [resultsPhase, setResultsPhase] = useState<'outbound' | 'return'>('outbound');
  /** Flight the assistant suggested (?flight=): shown first and marked in the results. */
  const [suggestedId, setSuggestedId] = useState<string | null>(null);
  const [flight, setFlight] = useState<FlightOption | null>(null);
  const [returnFlight, setReturnFlight] = useState<FlightOption | null>(null);
  /** Which flight's seat map is open: 0 = outbound, 1 = return. */
  const [seatLeg, setSeatLeg] = useState<0 | 1>(0);
  const [seats, setSeats] = useState<[ChosenSeat[], ChosenSeat[]]>([[], []]);
  const [travelers, setTravelers] = useState<TravelerForm[]>([]);
  const [hotel, setHotel] = useState<HotelPlan | null>(null);
  const [car, setCar] = useState<CarPlan | null>(null);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [items, setItems] = useState<TripItem[]>([]);
  /** End of each flight's seat hold from the API, and the message the seat map shows when the traveler has to pick again. */
  const [heldUntil, setHeldUntil] = useState<[string | null, string | null]>([null, null]);
  const [seatNotice, setSeatNotice] = useState<TranslationKey | null>(null);
  const today = riyadhToday();
  const roundTrip = Boolean(search?.returnDate && returnFlight);
  const firstHoldEnd = [heldUntil[0], roundTrip ? heldUntil[1] : null].filter((x): x is string => Boolean(x)).sort()[0] ?? null;
  const total = partySize(party);

  // A hold runs out during the steps that follow the seat maps: back to the seats, with the same seats chosen, to hold them again.
  useEffect(() => {
    if (!firstHoldEnd || !['hotel', 'car'].includes(stage)) return undefined;
    const id = window.setTimeout(() => {
      setShowConfirmation(false);
      setHeldUntil([null, null]);
      setSeatNotice('tpHoldExpired');
      setSeatLeg(0);
      setStage('seat');
    }, Math.max(0, Date.parse(firstHoldEnd) - Date.now()));
    return () => window.clearTimeout(id);
  }, [firstHoldEnd, stage]);

  // Back from the login page: pick up the chosen flights and go on to the travelers.
  useEffect(() => {
    const draft = user ? readDraft() : null;
    if (!draft) return;
    saveDraft(null);
    setSearch(draft.search);
    setFrom(draft.search.from); setTo(draft.search.to); setDeparture(draft.search.departure);
    if (draft.search.returnDate) { setReturnDate(draft.search.returnDate); setTripType('roundTrip'); }
    setParty(draft.search.party); setCabinClass(draft.search.cabinClass);
    setFlight(draft.flight);
    setReturnFlight(draft.returnFlight);
    setStage('travelers');
  }, [user]);

  const fromOptions = TRIP_CITIES.filter((city) => city !== to);
  const toOptions = TRIP_CITIES.filter((city) => city !== from);

  const togglePopover = (popover: 'trip' | 'passengers' | 'class') => { setOpenCityPicker(''); setOpenPopover((current) => (current === popover ? '' : popover)); };
  const toggleCityPicker = (field: 'from' | 'to') => { setOpenPopover(''); setOpenCityPicker((current) => (current === field ? '' : field)); };
  const chooseCity = (field: 'from' | 'to', city: TripCity) => { if (field === 'from') setFrom(city); else setTo(city); setOpenCityPicker(''); setMessage(null); };
  const handleCityPickerBlur = (event: FocusEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenCityPicker(''); };
  const handleCityPickerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); setOpenCityPicker(''); event.currentTarget.querySelector<HTMLButtonElement>('.city-picker-trigger')?.focus(); }
  };
  const swapCities = () => { setFrom(to); setTo(from); setOpenCityPicker(''); setOpenPopover(''); setMessage(null); };

  /** Passenger counts: 1-10 in all, at least one adult, no more infants than adults (each sits on an adult's lap). */
  const canChange = (key: keyof Party, delta: number) => {
    const next = { ...party, [key]: party[key] + delta };
    if (next[key] < 0 || next.adults < 1 || partySize(next) > MAX_TRAVELERS) return false;
    return next.infants <= next.adults;
  };
  const changeParty = (key: keyof Party, delta: number) => { if (canChange(key, delta)) { setParty({ ...party, [key]: party[key] + delta }); setMessage(null); } };

  const runSearch = useCallback(async (details: Search) => {
    setResults({ status: 'loading' });
    try {
      const found = await flightService.search({
        from: AIRPORT[details.from], to: AIRPORT[details.to], date: details.departure,
        returnDate: details.returnDate ?? undefined, ticketClass: details.cabinClass,
      });
      const byTime = (list: FlightOption[]) => list.sort((a, b) => a.departureTime.localeCompare(b.departureTime));
      setResults({ status: 'ready', outbound: byTime(found.outbound), back: found.returnFlights ? byTime(found.returnFlights) : null });
    } catch (error) {
      setResults({ status: 'error', message: errorKey(error) });
    }
  }, []);

  const startSearch = (details: Search) => {
    setSearch(details);
    setResultsPhase('outbound');
    setReturnFlight(null);
    setShowResults(true);
    setOpenCityPicker(''); setOpenPopover(''); setMessage(null);
    void runSearch(details);
  };

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    if (from === to) { setMessage('tpErrSameAirport'); return; }
    if (!departure) { setMessage('tpErrNoDate'); return; }
    if (departure < today) { setMessage('tpErrPastDate'); return; }
    if (tripType === 'roundTrip' && !returnDate) { setMessage('tpErrNoReturnDate'); return; }
    if (tripType === 'roundTrip' && returnDate < departure) { setMessage('tpErrReturnBeforeDeparture'); return; }
    setSuggestedId(null);
    startSearch({ from, to, departure, returnDate: tripType === 'roundTrip' ? returnDate : null, passengers: seatCount(party), party, cabinClass });
  };

  // From the assistant: /book-flight?flight=<id> fills the search with that flight's route and day and lists it first.
  const linkedFlight = new URLSearchParams(query).get('flight');
  // From the assistant: ?hotel=<id>&city=<city> or ?car=<id>&city=<city> sets the destination; that hotel or car is selected in its step.
  const params = new URLSearchParams(query);
  const linkedStay = params.get('hotel') || params.get('car') ? { hotel: params.get('hotel'), car: params.get('car'), city: params.get('city') ?? '' } : null;
  const [wanted, setWanted] = useState<{ hotel: string | null; car: string | null; city: string } | null>(null);
  useEffect(() => {
    if (!linkedStay) return;
    setLocation(routes.passenger.flights, { replace: true });
    const dest = airportCityFor(linkedStay.city);
    if (!dest) return;
    setWanted(linkedStay);
    setTo(dest);
    if (from === dest) setFrom(dest === 'Riyadh' ? 'Jeddah' : 'Riyadh');
    setStage('flight'); setMessage(null);
    // Only when a new link arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedStay?.hotel, linkedStay?.car, linkedStay?.city]);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  useEffect(() => {
    if (!linkedFlight) return;
    // Clearing ?flight= from the address runs this effect again; the request keeps going (only unmounting stops it).
    setLocation(routes.passenger.flights, { replace: true });
    flightService.getById(linkedFlight).then((linked) => {
      const a = AIRPORT_CITY[linked.from], b = AIRPORT_CITY[linked.to];
      if (!mounted.current || !a || !b) return;
      const day = riyadhDay(linked.departureTime);
      setFrom(a); setTo(b); setDeparture(day); setTripType('oneWay'); setStage('flight');
      setSuggestedId(linked.id);
      startSearch({ from: a, to: b, departure: day, returnDate: null, passengers: seatCount(party), party, cabinClass });
    }).catch(() => { if (mounted.current) setMessage('tpErrLinkedFlight'); });
    // Only when a new link arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedFlight]);

  // Keyboard and screen readers: the results dialog takes focus when it opens, and each new step's heading when the step changes.
  const resultsClose = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (showResults) resultsClose.current?.focus(); }, [showResults, resultsPhase]);
  const firstStage = useRef(true);
  useEffect(() => {
    if (firstStage.current) { firstStage.current = false; return; }
    const heading = document.querySelector<HTMLElement>('.passenger-app .step-panel h2, .passenger-app .complete-panel h2, .passenger-app #welcome-title');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: false }); }
  }, [stage, seatLeg]);

  useEffect(() => {
    if (!showResults) return undefined;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowResults(false); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showResults]);

  const resetLater = () => { setSeats([[], []]); setHeldUntil([null, null]); setSeatLeg(0); };
  /** Flights chosen: signed-out travelers log in first and come back to the travelers step. */
  const flightsChosen = (outbound: FlightOption, back: FlightOption | null) => {
    setShowResults(false);
    if (!user && search) {
      saveDraft({ search, flight: outbound, returnFlight: back });
      setLocation(`${routes.login}?next=${encodeURIComponent(routes.passenger.flights)}`);
      return;
    }
    setStage('travelers');
  };
  const chooseFlight = (option: FlightOption) => {
    if (resultsPhase === 'outbound') {
      setFlight(option);
      resetLater();
      // Round trip: the same dialog now lists the flights back.
      if (search?.returnDate) { setResultsPhase('return'); return; }
      setReturnFlight(null);
      flightsChosen(option, null);
    } else {
      setReturnFlight(option);
      resetLater();
      if (flight) flightsChosen(flight, option);
    }
  };

  const goToLogin = () => {
    if (!flight || !search) return;
    saveDraft({ search, flight, returnFlight: roundTrip ? returnFlight : null });
    setLocation(`${routes.login}?next=${encodeURIComponent(routes.passenger.flights)}`);
  };

  /** Seats picked (any number, or none to skip): picked seats are held for 10 minutes; the rest are given when booking. */
  const completeSeats = async (chosen: ChosenSeat[]): Promise<TranslationKey | null> => {
    const legFlight = seatLeg === 0 ? flight : returnFlight;
    if (!legFlight || !search) return null;
    try {
      const hold = chosen.length ? await flightService.hold(legFlight.id, chosen.map((seat) => seat.id)) : null;
      setHeldUntil((current) => (seatLeg === 0 ? [hold?.heldUntil || null, current[1]] : [current[0], hold?.heldUntil || null]));
      setSeatNotice(null);
      setSeats((current) => (seatLeg === 0 ? [chosen, current[1]] : [current[0], chosen]));
      if (seatLeg === 0 && roundTrip) setSeatLeg(1);
      else setStage('hotel');
      return null;
    } catch (error) {
      if (httpStatus(error) === 401) { logout(); goToLogin(); return null; }
      return errorKey(error, 'tpErrSeatTaken');
    }
  };

  /** Expected price of one flight: picked seats exactly, the others from the lowest fare; children 75%, infants 10% of the base. */
  const legEstimate = (legFlight: FlightOption, legSeats: ChosenSeat[], legTravelers: TravelerForm[]): { estimate: number; exact: boolean } => {
    let seatIndex = 0, estimate = 0, exact = true;
    for (const traveler of legTravelers) {
      if (traveler.type === 'INFANT') { estimate += legFlight.basePrice * FARE_SHARE.INFANT; continue; }
      const seat = legSeats[seatIndex++];
      if (!seat) exact = false;
      estimate += (seat ? seat.price : legFlight.lowestPrice ?? legFlight.basePrice) * FARE_SHARE[traveler.type];
    }
    return { estimate: Math.round(estimate * 100) / 100, exact };
  };
  // Each flight uses the travelers' age groups on its own day (the server does the same): a baby who turns 2 before the
  // flight back is a child with a seat on that flight.
  const travelersOn = (legFlight: FlightOption) => travelers.map((x) => ({ ...x, type: passengerTypeOn(x.dateOfBirth, riyadhDay(legFlight.departureTime)) }));
  const outboundTravelers = flight ? travelersOn(flight) : travelers;
  const returnTravelers = roundTrip && returnFlight ? travelersOn(returnFlight) : null;
  const legs: TripLeg[] = flight ? [
    { flight, seats: seats[0], travelers: outboundTravelers, ...legEstimate(flight, seats[0], outboundTravelers) },
    ...(returnFlight && returnTravelers ? [{ flight: returnFlight, seats: seats[1], travelers: returnTravelers, ...legEstimate(returnFlight, seats[1], returnTravelers) }] : []),
  ] : [];

  /**
   * Books the outbound flight first (it must succeed), then the flight back, the hotel and the car at the same time.
   * A later part that fails is shown on the Ready step.
   */
  const book = async (): Promise<TranslationKey | null> => {
    if (!flight || !search) return null;
    const bookLeg = (leg: TripLeg) => {
      let seatIndex = 0;
      const list = leg.travelers.map(({ fullName, passportNumber, dateOfBirth, type }) => {
        const seat = type === 'INFANT' ? undefined : leg.seats[seatIndex++];
        return { fullName, passportNumber, dateOfBirth, ...(seat && { seatId: seat.id }) };
      });
      return bookingService.create({ flightId: leg.flight.id, ticketClass: search.cabinClass, travelers: list });
    };
    const legName = (index: number) => (legs.length > 1 ? (index === 0 ? 'outbound' : 'return') : null);
    const booked: TripItem[] = [];
    try {
      const result = await bookLeg(legs[0]);
      booked.push({ kind: 'flight', id: result.id, total: result.totalPrice, paid: false, leg: legName(0), flight: legs[0].flight, travelers: result.travelers });
    } catch (error) {
      if (httpStatus(error) === 401) { logout(); goToLogin(); return null; }
      if (httpStatus(error) === 409) {
        // A seat was taken since it was held: back to the seat map, which reloads and says why.
        setShowConfirmation(false);
        setHeldUntil([null, null]);
        setSeatNotice('tpErrSeatTaken');
        setSeatLeg(0);
        setStage('seat');
      }
      return errorKey(error, 'tpErrSeatTaken');
    }
    const [back, hotelResult, carResult] = await Promise.allSettled([
      legs[1] ? bookLeg(legs[1]) : Promise.resolve(null),
      hotel ? tripService.bookHotel({ hotelId: hotel.hotelId, checkIn: hotel.checkIn, checkOut: hotel.checkOut, guests: hotel.guests }) : Promise.resolve(null),
      car ? tripService.rentCar({ carId: car.carId, pickupDate: car.pickup, returnDate: car.returnDate, withInsurance: false }) : Promise.resolve(null),
    ]);
    if (legs[1]) {
      booked.push(back.status === 'fulfilled' && back.value
        ? { kind: 'flight', id: back.value.id, total: back.value.totalPrice, paid: false, leg: 'return', flight: legs[1].flight, travelers: back.value.travelers }
        : { kind: 'flight', id: '', total: 0, paid: false, leg: 'return', flight: legs[1].flight, travelers: [], problem: errorKey(back.status === 'rejected' ? back.reason : null, 'tpErrSeatTaken') });
    }
    if (hotel) {
      booked.push(hotelResult.status === 'fulfilled' && hotelResult.value
        ? { kind: 'hotel', id: hotelResult.value.id, total: hotelResult.value.totalPrice, paid: false, hotel }
        : { kind: 'hotel', id: '', total: 0, paid: false, hotel, problem: errorKey(hotelResult.status === 'rejected' ? hotelResult.reason : null) });
    }
    if (car) {
      booked.push(carResult.status === 'fulfilled' && carResult.value
        ? { kind: 'car', id: carResult.value.id, total: carResult.value.totalPrice, paid: false, car }
        : { kind: 'car', id: '', total: 0, paid: false, car, problem: errorKey(carResult.status === 'rejected' ? carResult.reason : null, 'tpErrCarTaken') });
    }
    setItems(booked);
    setShowConfirmation(false);
    setStage('complete');
    return null;
  };

  /** Simulated payment of every booked, unpaid part of the trip (POST /api/payments), all at once. No card details anywhere. */
  const payAll = async (): Promise<TranslationKey | null> => {
    let problem: TranslationKey | null = null;
    const next = await Promise.all(items.map(async (item) => {
      if (!item.id || item.paid) return item;
      try {
        await tripService.pay(item.kind, item.id);
        return { ...item, paid: true };
      } catch (error) {
        if (errorCode(error) === 'ALREADY_PAID') return { ...item, paid: true }; // already paid in another tab
        problem = errorKey(error);
        return item;
      }
    }));
    setItems(next);
    return problem;
  };

  const startOver = () => {
    setStage('flight'); setSearch(null); setResults(null); setShowResults(false); setFlight(null); setReturnFlight(null); setResultsPhase('outbound');
    resetLater(); setTravelers([]); setCar(null); setHotel(null); setShowConfirmation(false); setItems([]); setMessage(null); setSeatNotice(null); setSuggestedId(null); setWanted(null);
  };

  const progressSteps: { id: Stage; label: TranslationKey }[] = [
    { id: 'flight', label: 'tpModeFlight' }, { id: 'travelers', label: 'tpModeTravelers' }, { id: 'seat', label: 'tpModeSeat' },
    { id: 'hotel', label: 'tpModeHotel' }, { id: 'car', label: 'tpModeCar' }, { id: 'complete', label: 'tpModeReady' },
  ];
  const currentProgressIndex = progressSteps.findIndex((step) => step.id === stage);
  const copy: Record<Stage, [TranslationKey, TranslationKey, TranslationKey, TranslationKey]> = {
    flight: ['tpEyebrowFlight', 'tpTitleFlight1', 'tpTitleFlight2', 'tpNoteFlight'],
    seat: ['tpEyebrowSeat', 'tpTitleSeat1', 'tpTitleSeat2', 'tpNoteSeat'],
    travelers: ['tpEyebrowTravelers', 'tpTitleTravelers1', 'tpTitleTravelers2', 'tpNoteTravelers'],
    hotel: ['tpEyebrowHotel', 'tpTitleHotel1', 'tpTitleHotel2', 'tpNoteHotel'],
    car: ['tpEyebrowCar', 'tpTitleCar1', 'tpTitleCar2', 'tpNoteCar'],
    complete: ['tpEyebrowDone', 'tpTitleDone1', 'tpTitleDone2', 'tpNoteDone'],
  };
  const [eyebrow, title1, title2, note] = copy[stage];
  const airlineName = (option: FlightOption) => (language === 'ar' ? option.airline.nameAr : option.airline.name) || t('tpAirlineUnknown');
  const duration = (option: FlightOption) => {
    const minutes = durationMinutes(option.departureTime, option.arrivalTime);
    return t('tpDuration', { h: format.number(Math.floor(minutes / 60)), m: format.number(minutes % 60) });
  };
  const legFlight = seatLeg === 0 ? flight : returnFlight;
  const arrivalDay = flight ? riyadhDay(flight.arrivalTime) || search?.departure || departure : departure;
  const homeDay = roundTrip && returnFlight ? riyadhDay(returnFlight.departureTime) : null;
  const seatedNames = (seatLeg === 1 && returnTravelers ? returnTravelers : outboundTravelers).filter((x) => x.type !== 'INFANT').map((x) => x.fullName);
  // Car: in the arrival city from 30 minutes after landing, back 2 hours before the flight home; or in the home city after landing back.
  const carPlaces: CarPlace[] = flight && search ? [
    ...servedCities(search.to).map((city) => ({
      city, when: 'arrival' as const, earliest: ceilHalfHour(addMinutes(riyadhDateTime(flight.arrivalTime), 30)),
      latest: roundTrip && returnFlight ? addMinutes(riyadhDateTime(returnFlight.departureTime), -120) : null,
    })),
    ...(roundTrip && returnFlight ? servedCities(search.from).map((city) => ({
      city, when: 'home' as const, earliest: ceilHalfHour(addMinutes(riyadhDateTime(returnFlight.arrivalTime), 30)), latest: null,
    })) : []),
  // A visit too short to pick a car up and return it in time offers no car there.
  ].filter((place) => !place.latest || place.latest > place.earliest) : [];
  const sortedResults = results?.status === 'ready' ? (resultsPhase === 'outbound' ? results.outbound : results.back ?? []) : [];
  // The assistant's flight first.
  const resultList = suggestedId && resultsPhase === 'outbound' ? [...sortedResults].sort((a, b) => Number(b.id === suggestedId) - Number(a.id === suggestedId)) : sortedResults;
  const resultFrom = resultsPhase === 'outbound' ? search?.from : search?.to;
  const resultTo = resultsPhase === 'outbound' ? search?.to : search?.from;

  return (
    <PassengerShell>
      <main className="tarhal-page tframe">
        <FrameHeader note="tpHeaderNote" />
        <Sidebar />
        <div className="tarhal-shell tframe-content" data-frame="content">
          <section className="welcome" aria-labelledby="welcome-title">
            <div className="welcome-copy">
              <p className="eyebrow">{t(eyebrow)}</p>
              <h1 id="welcome-title">{t(title1)}<br />{t(title2)}</h1>
              <p className="welcome-note">{t(stage === 'hotel' && homeDay && homeDay === arrivalDay ? 'tpNoteHotelNone' : note, { city: cityLabel(t, search?.to ?? to) })}</p>
            </div>
            <div className="hero-art-reserved" aria-hidden="true">
              <span className="hero-orbit-ring hero-orbit-ring-outer" />
              <span className="hero-orbit-ring hero-orbit-ring-inner" />
              <span className="hero-orbit-dot hero-orbit-dot-one" />
              <span className="hero-orbit-dot hero-orbit-dot-two" />
              <span className="hero-orbit-dot hero-orbit-dot-three" />
              <span className="hero-orbit-dot hero-orbit-dot-four" />
              <span className="hero-orbit-globe"><Plane size={23} strokeWidth={1.5} /></span>
            </div>
          </section>

          <div className="journey-progress" aria-label={t('tpProgress')}>
            {progressSteps.map((step, index) => {
              const isCurrent = index === currentProgressIndex;
              const isDone = index < currentProgressIndex;
              return (
                <span className="progress-step-pair" key={step.id}>
                  <span className={`progress-item${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}`} aria-current={isCurrent ? 'step' : undefined}>
                    <span className="progress-number">{isDone ? <Check size={13} /> : format.number(index + 1)}</span>
                    <span className="progress-label">{t(step.label)}</span>
                  </span>
                  {index < progressSteps.length - 1 && <span className={`progress-line${index < currentProgressIndex ? ' passed' : ''}`} aria-hidden="true" />}
                </span>
              );
            })}
          </div>

          <div className="stage-view" key={`${stage}-${seatLeg}`}>
          {stage === 'flight' && (
            <section className="booking-panel" aria-label={t('tpPlanJourney')}>
              <nav className="mode-tabs" aria-label={t('tpServices')}>
                {modes.map(({ id, icon: Icon, label, badge }) => {
                  const isFlight = id === 'flight';
                  return (
                    <button className={`mode-tab${isFlight ? ' active' : ''}`} key={id} type="button" aria-pressed={isFlight} disabled={!isFlight}>
                      <Icon size={16} strokeWidth={2.1} style={id === 'hotel' ? { transform: 'scale(1.4)' } : undefined} />
                      <span>{t(label)}</span>
                      {badge && <span className="soon-tag">{t(badge)}</span>}
                    </button>
                  );
                })}
              </nav>

              <form className="booking-form" onSubmit={onSearch} data-testid="form-flight-search">
                <div className="booking-options">
                  <div className="option-wrap">
                    <button className="option-select" type="button" aria-expanded={openPopover === 'trip'} onClick={() => togglePopover('trip')} data-testid="button-trip-type">
                      {t(TRIP_TYPES.find((type) => type.id === tripType)!.label)}<ChevronDown size={14} />
                    </button>
                    {openPopover === 'trip' && (
                      <div className="option-popover trip-popover" role="group" aria-label={t('tpTripType')}>
                        {TRIP_TYPES.map((type) => (
                          <button key={type.id} className={tripType === type.id ? 'chosen' : ''} type="button" disabled={type.soon}
                            onClick={() => { setTripType(type.id); setOpenPopover(''); setMessage(null); }} data-testid={`option-trip-${type.id}`}>
                            {t(type.label)}{type.soon ? ` · ${t('tpSoon')}` : ''}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="option-wrap">
                    <button className="option-select" type="button" aria-expanded={openPopover === 'passengers'} onClick={() => togglePopover('passengers')} data-testid="button-passengers">
                      <UsersRound size={14} /> {format.number(total).padStart(2, '0')} {t(total === 1 ? 'tpPassenger' : 'tpPassengers')}<ChevronDown size={14} />
                    </button>
                    {openPopover === 'passengers' && (
                      <div className="option-popover passenger-popover party-popover" data-testid="popover-passengers">
                        {PARTY_ROWS.map((row) => (
                          <div className="party-row" key={row.key}>
                            <div>
                              <span className="popover-title">{t(row.label)}</span>
                              <span className="popover-caption">{t(row.caption)}</span>
                            </div>
                            <div className="stepper">
                              <button type="button" aria-label={`${t('tpRemovePassenger')}: ${t(row.label)}`} disabled={!canChange(row.key, -1)} onClick={() => changeParty(row.key, -1)} data-testid={`button-remove-${row.key}`}><Minus size={14} /></button>
                              <span aria-live="polite" data-testid={`text-${row.key}`}>{format.number(party[row.key])}</span>
                              <button type="button" aria-label={`${t('tpAddPassenger')}: ${t(row.label)}`} disabled={!canChange(row.key, 1)} onClick={() => changeParty(row.key, 1)} data-testid={`button-add-${row.key}`}><Plus size={14} /></button>
                            </div>
                          </div>
                        ))}
                        <p className="party-note">{t('tpPartyRules', { max: format.number(MAX_TRAVELERS) })}</p>
                      </div>
                    )}
                  </div>

                  <div className="option-wrap">
                    <button className="option-select" type="button" aria-expanded={openPopover === 'class'} onClick={() => togglePopover('class')} data-testid="button-cabin">
                      {t(CABINS.find((cabin) => cabin.id === cabinClass)!.label)}<ChevronDown size={14} />
                    </button>
                    {openPopover === 'class' && (
                      <div className="option-popover class-popover" role="group" aria-label={t('tpCabinClass')}>
                        {CABINS.map((cabin) => (
                          <button key={cabin.id} className={cabinClass === cabin.id ? 'chosen' : ''} type="button" onClick={() => { setCabinClass(cabin.id); setOpenPopover(''); }}>{t(cabin.label)}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="fields-row">
                  {(['from', 'to'] as const).map((field, index) => {
                    const value = field === 'from' ? from : to;
                    const options = field === 'from' ? fromOptions : toOptions;
                    return (
                      <div key={field} className="contents">
                        {index === 1 && (
                          <button className="swap-button" type="button" aria-label={t('tpSwapCities')} onClick={swapCities}><ArrowLeftRight size={19} /></button>
                        )}
                        <div className="city-picker-wrap" onBlur={handleCityPickerBlur} onKeyDown={handleCityPickerKeyDown}>
                          <button className="city-field city-picker-trigger" type="button"
                            aria-label={t(field === 'from' ? 'tpFromSelected' : 'tpToSelected', { city: cityLabel(t, value) })}
                            aria-expanded={openCityPicker === field} aria-controls={openCityPicker === field ? `${field}-city-options` : undefined}
                            onClick={() => toggleCityPicker(field)} data-testid={`button-city-${field}`}>
                            <span className="field-label">{t(field === 'from' ? 'tpFromLabel' : 'tpToLabel')}</span>
                            <span className="city-picker-value">{cityLabel(t, value)}</span>
                            <ChevronDown className="city-picker-chevron" size={15} aria-hidden="true" />
                          </button>
                          {openCityPicker === field && (
                            <div className="city-popover" id={`${field}-city-options`} role="group" aria-label={t(field === 'from' ? 'tpFromOptions' : 'tpToOptions')}>
                              {options.map((city) => (
                                <button className={`city-option${value === city ? ' chosen' : ''}`} key={city} type="button" aria-pressed={value === city}
                                  onClick={() => chooseCity(field, city)} data-testid={`option-city-${field}-${city}`}>{cityLabel(t, city)}</button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* His date box: one field for a one-way trip, DEPARTURE and RETURN side by side for a round trip. */}
                  <div className={`date-field${tripType === 'roundTrip' ? '' : ' date-field-single'}`}>
                    <label>
                      <span className="field-label">{t('tpDepartureLabel')}</span>
                      <span className="date-input-line">
                        <input aria-label={t('tpDepartureDate')} type="date" dir="ltr" value={departure} min={today} onChange={(event) => { setDeparture(event.target.value); setMessage(null); }} data-testid="input-departure" />
                        <CalendarDays size={17} aria-hidden="true" />
                      </span>
                    </label>
                    {tripType === 'roundTrip' && (
                      <label>
                        <span className="field-label">{t('tpReturnLabel')}</span>
                        <span className="date-input-line">
                          <input aria-label={t('tpReturnDateLabel')} type="date" dir="ltr" value={returnDate} min={departure || today} onChange={(event) => { setReturnDate(event.target.value); setMessage(null); }} data-testid="input-return" />
                          <CalendarDays size={17} aria-hidden="true" />
                        </span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="form-footer">
                  <p className={`form-message${message ? ' visible' : ''}`} aria-live="polite">{message ? t(message) : ' '}</p>
                  {wanted && !message && (
                    <p className="linked-stay-note" role="status" data-testid="text-linked-stay">{t(wanted.hotel ? 'tpLinkedHotel' : 'tpLinkedCar', { city: cityLabel(t, wanted.city) })}</p>
                  )}
                  <button className="search-button" type="submit" data-testid="button-search-flights"><span>{t('tpSearchFlights')}</span><ArrowRight className="rtl:-scale-x-100" size={21} /></button>
                </div>
              </form>
            </section>
          )}

          {stage === 'travelers' && flight && search && (
            <TravelerDetailsStep types={partyTypes(search.party)} departureDay={riyadhDay(flight.departureTime)} initial={travelers}
              onBack={() => { setStage('flight'); setResultsPhase('outbound'); setShowResults(true); }}
              onComplete={(list) => { setTravelers(list); setSeatLeg(0); setStage('seat'); }} />
          )}
          {stage === 'seat' && legFlight && search && (
            <SeatSelectionStep key={legFlight.id} flight={legFlight} names={seatedNames} cabinClass={search.cabinClass} initialSeatIds={seats[seatLeg].map((x) => x.id)}
              notice={seatLeg === 0 ? seatNotice : null} leg={roundTrip ? (seatLeg === 0 ? 'outbound' : 'return') : null}
              onBack={() => { if (seatLeg === 1) { setSeatLeg(0); return; } setStage('travelers'); }} onComplete={completeSeats} />
          )}
          {(stage === 'hotel' || stage === 'car') && <HoldTimer until={firstHoldEnd} />}
          {stage === 'hotel' && flight && search && (
            <HotelStayStep cities={servedCities(search.to)} firstDay={arrivalDay} lastDay={homeDay} guests={partySize(search.party)} initial={hotel}
              prefer={wanted?.hotel ? { id: wanted.hotel, city: wanted.city } : null}
              onBack={() => { setSeatLeg(roundTrip ? 1 : 0); setStage('seat'); }} onSkip={() => { setHotel(null); setStage('car'); }} onComplete={(plan) => { setHotel(plan); setStage('car'); }} />
          )}
          {stage === 'car' && flight && (
            <CarRentalStep places={carPlaces} initial={car} prefer={wanted?.car ? { id: wanted.car, city: wanted.city } : null}
              onBack={() => setStage('hotel')} onSkip={() => { setCar(null); setShowConfirmation(true); }} onComplete={(plan) => { setCar(plan); setShowConfirmation(true); }} />
          )}

          {stage === 'complete' && items.length > 0 && <TripReady items={items} onPay={payAll} onStartOver={startOver} />}
          </div>

          <footer className="page-footer"><span>{t('tpFooter')}</span></footer>
        </div>

        {showResults && search && (
          <div className="flight-results-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowResults(false); }} data-testid="overlay-flight-results">
            <section className="flight-results-dialog" role="dialog" aria-modal="true" aria-labelledby="flight-results-title">
              <button ref={resultsClose} className="dialog-close" type="button" aria-label={t('tpCloseResults')} onClick={() => setShowResults(false)}><X size={18} /></button>
              <div className="flight-results-heading">
                <div>
                  <p className="dialog-eyebrow">{search.returnDate ? t(resultsPhase === 'outbound' ? 'tpOutboundFlight' : 'tpReturnFlight') : t('tpResultsEyebrow')}</p>
                  <h2 id="flight-results-title">{t(resultsPhase === 'outbound' ? 'tpResultsTitle' : 'tpReturnResultsTitle')}</h2>
                  <p className="flight-results-route">
                    <span>{cityLabel(t, resultFrom ?? search.from)}</span><ArrowRight className="rtl:-scale-x-100" size={14} /><span>{cityLabel(t, resultTo ?? search.to)}</span>
                    <span>{format.date(resultsPhase === 'outbound' ? search.departure : search.returnDate ?? search.departure)}</span>
                  </p>
                </div>
              </div>
              <div className="flight-results-summary">
                <span>{partyText(t, format, partyTypes(search.party).map((type) => ({ type, fullName: '', passportNumber: '', dateOfBirth: '' })))}</span>
                <span>{t(CABINS.find((cabin) => cabin.id === search.cabinClass)!.label)}</span>
                <span>{t(search.returnDate ? 'tpRoundTrip' : 'tpOneWay')}</span>
                {resultsPhase === 'return' && flight && <span>{t('tpOutboundChosen', { number: flight.flightNumber })}</span>}
              </div>
              <div className="flight-results-list" aria-live="polite">
                {results?.status === 'loading' && <p className="passenger-state" role="status">{t('tpSearching')}</p>}
                {results?.status === 'error' && (
                  <div className="passenger-state" role="alert"><p>{t(results.message)}</p><button type="button" className="back-button" onClick={() => void runSearch(search)}>{t('retry')}</button></div>
                )}
                {results?.status === 'ready' && resultList.length === 0 && (
                  <div className="passenger-state" data-testid="text-no-flights">
                    <p>{t(resultsPhase === 'outbound' ? 'tpNoFlights' : 'tpNoReturnFlights')}</p>
                    {resultsPhase === 'return' && <button type="button" className="back-button" onClick={() => setResultsPhase('outbound')}>{t('tpBackToOutbound')}</button>}
                  </div>
                )}
                {results?.status === 'ready' && resultList.map((option) => {
                  const enough = option.availableSeats >= search.passengers;
                  // Same-day round trip: the flight back must leave at least 2 hours after the outbound flight lands.
                  const tooSoon = resultsPhase === 'return' && !!flight && Date.parse(option.departureTime) < Date.parse(flight.arrivalTime) + MIN_TURNAROUND_MS;
                  const beforeLanding = tooSoon && !!flight && Date.parse(option.departureTime) <= Date.parse(flight.arrivalTime);
                  return (
                    <article className={`flight-result-card${option.id === suggestedId ? ' is-suggested' : ''}`} key={option.id} data-testid={`flight-${option.flightNumber}`}>
                      {option.id === suggestedId && <span className="flight-suggested-tag"><Sparkles size={12} aria-hidden="true" /> {t('tpSuggestedByAssistant')}</span>}
                      <span className="flight-airline-mark"><Plane size={19} /></span>
                      <div className="flight-result-main">
                        <div className="flight-airline-row"><strong>{airlineName(option)}</strong><span dir="ltr">{option.flightNumber}</span></div>
                        <div className="flight-time-row">
                          <div><strong dir="ltr">{riyadhTime(option.departureTime)}</strong><span>{cityLabel(t, option.from)}</span></div>
                          <div className="flight-duration"><span>{duration(option)}</span><span /><span>{t('tpNonstop')}</span></div>
                          <div className="flight-arrival"><strong dir="ltr">{riyadhTime(option.arrivalTime)}</strong><span>{cityLabel(t, option.to)}</span></div>
                        </div>
                      </div>
                      <div className="flight-result-fare">
                        <small>{t('tpFromPrice')}</small>
                        <strong>{option.lowestPrice === null ? '—' : <Money sar={option.lowestPrice} />}</strong>
                        <span>{t('tpSeatsLeft', { count: format.number(option.availableSeats) })}</span>
                        <button className="flight-select-button" type="button" disabled={!enough || tooSoon} onClick={() => chooseFlight(option)} data-testid={`button-select-flight-${option.flightNumber}`}>
                          {beforeLanding ? t('tpLeavesBeforeArrival') : tooSoon ? t('tpTooSoonAfterArrival') : enough ? t('tpSelect') : t('tpNotEnoughSeats')} <ArrowRight className="rtl:-scale-x-100" size={14} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        )}
        {showConfirmation && flight && (
          <ConfirmationPopup legs={legs} hotel={hotel} car={car} onBook={book} onClose={() => setShowConfirmation(false)} />
        )}
      </main>
    </PassengerShell>
  );
}

