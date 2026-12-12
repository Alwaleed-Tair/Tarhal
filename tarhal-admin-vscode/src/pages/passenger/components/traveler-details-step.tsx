import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Baby, CalendarDays, IdCard, UserRound, UsersRound } from 'lucide-react';
import { useFormat, useT } from '@/i18n/use-i18n';
import type { TranslationKey } from '@/i18n/translations';
import { addDays, passengerTypeOn, riyadhToday, type PassengerType } from '../trip';

/** One traveler as entered: the age group comes from the passenger counts, the date of birth must match it. */
export type TravelerForm = { type: PassengerType; fullName: string; passportNumber: string; dateOfBirth: string };

type Props = {
  types: PassengerType[];
  /** Riyadh day of the outbound flight: ages are worked out on that day, like the server does. */
  departureDay: string;
  initial: TravelerForm[];
  onBack: () => void;
  onComplete: (travelers: TravelerForm[]) => void;
};
type Errors = Partial<Record<'fullName' | 'passportNumber' | 'dateOfBirth', TranslationKey>>;

const TYPE_LABEL: Record<PassengerType, TranslationKey> = { ADULT: 'tpAdult', CHILD: 'tpChild', INFANT: 'tpInfant' };
const AGE_ERROR: Record<PassengerType, TranslationKey> = { ADULT: 'tpErrAgeAdult', CHILD: 'tpErrAgeChild', INFANT: 'tpErrAgeInfant' };

/** Name, passport and date of birth, checked the same way as POST /api/bookings so its 400 stays rare. */
function check(traveler: TravelerForm, departureDay: string): Errors {
  const errors: Errors = {};
  if (traveler.fullName.trim().split(/\s+/).filter(Boolean).length < 2) errors.fullName = 'tpErrFullName';
  if (!/^[A-Za-z0-9]{5,20}$/.test(traveler.passportNumber.trim())) errors.passportNumber = 'tpErrPassport';
  if (!traveler.dateOfBirth || traveler.dateOfBirth >= riyadhToday()) errors.dateOfBirth = 'tpErrBirthDate';
  else if (passengerTypeOn(traveler.dateOfBirth, departureDay) !== traveler.type) errors.dateOfBirth = AGE_ERROR[traveler.type];
  return errors;
}

/** Date-of-birth limits for each age group on the day of departure (the date picker opens in the right years). */
function birthRange(type: PassengerType, departureDay: string): { min?: string; max: string } {
  const yearsBefore = (years: number) => `${Number(departureDay.slice(0, 4)) - years}${departureDay.slice(4)}`;
  const today = riyadhToday();
  const cap = (day: string) => (day < today ? day : addDays(today, -1));
  if (type === 'INFANT') return { min: addDays(yearsBefore(2), 1), max: cap(departureDay) };
  if (type === 'CHILD') return { min: addDays(yearsBefore(12), 1), max: yearsBefore(2) };
  return { min: '1900-01-01', max: yearsBefore(12) };
}

/**
 * The travelers step, right after choosing the flight: a form for every traveler in the passenger counts
 * (adults, children, infants), as each one's details are needed for the booking.
 */
export default function TravelerDetailsStep({ types, departureDay, initial, onBack, onComplete }: Props) {
  const t = useT();
  const format = useFormat();
  const [travelers, setTravelers] = useState<TravelerForm[]>(() => {
    const left = [...initial];
    return types.map((type) => {
      const index = left.findIndex((x) => x.type === type);
      return index >= 0 ? left.splice(index, 1)[0] : { type, fullName: '', passportNumber: '', dateOfBirth: '' };
    });
  });
  const [shown, setShown] = useState(false);
  const errors = travelers.map((x) => check(x, departureDay));
  const valid = errors.every((e) => Object.keys(e).length === 0);

  const update = (index: number, field: keyof Omit<TravelerForm, 'type'>, value: string) =>
    setTravelers((list) => list.map((traveler, i) => (i === index ? { ...traveler, [field]: value } : traveler)));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShown(true);
    if (valid) onComplete(travelers.map((x) => ({ ...x, fullName: x.fullName.trim().replace(/\s+/g, ' '), passportNumber: x.passportNumber.trim().toUpperCase() })));
  };

  // "Adult 2", "Child 1"...: numbered within each group.
  const numberInGroup = (index: number) => travelers.slice(0, index + 1).filter((x) => x.type === travelers[index].type).length;

  return (
    <section className="step-panel traveler-step" aria-labelledby="traveler-step-title" data-testid="panel-travelers">
      <div className="step-heading">
        <div>
          <p className="step-kicker"><span className="step-kicker-mark"><UsersRound size={15} /></span>{t('tpTravelersKicker')}</p>
          <h2 id="traveler-step-title">{t('tpTravelersTitle')}</h2>
          <p className="step-intro">{t('tpTravelersIntro')}</p>
        </div>
      </div>

      <form onSubmit={submit} noValidate>
        {travelers.map((traveler, index) => {
          const error = shown ? errors[index] : {};
          const id = (field: string) => `traveler-${index}-${field}`;
          const range = birthRange(traveler.type, departureDay);
          return (
            <fieldset className="traveler-card" key={index} data-type={traveler.type}>
              <legend className="field-label">
                {traveler.type === 'INFANT' ? <Baby size={14} aria-hidden="true" /> : <UserRound size={14} aria-hidden="true" />}{' '}
                {t(TYPE_LABEL[traveler.type])} {format.number(numberInGroup(index))}
                <span className="traveler-age-note"> · {t(traveler.type === 'ADULT' ? 'tpAdultAges' : traveler.type === 'CHILD' ? 'tpChildAges' : 'tpInfantAges')}</span>
              </legend>
              <div className="rental-fields">
                <label className="rental-field" htmlFor={id('name')}>
                  <span className="field-label">{t('tpFullName')}</span>
                  <span className="rental-input-wrap">
                    <UserRound size={17} aria-hidden="true" />
                    <input id={id('name')} value={traveler.fullName} autoComplete={index === 0 ? 'name' : 'off'} onChange={(e) => update(index, 'fullName', e.target.value)}
                      aria-invalid={Boolean(error.fullName)} aria-describedby={error.fullName ? id('name-error') : undefined} data-testid={`input-traveler-name-${index}`} />
                  </span>
                  {error.fullName && <small className="traveler-error" id={id('name-error')}>{t(error.fullName)}</small>}
                </label>
                <label className="rental-field" htmlFor={id('passport')}>
                  <span className="field-label">{t('passportNumber')}</span>
                  <span className="rental-input-wrap">
                    <IdCard size={17} aria-hidden="true" />
                    <input id={id('passport')} dir="ltr" value={traveler.passportNumber} autoComplete="off" onChange={(e) => update(index, 'passportNumber', e.target.value)}
                      aria-invalid={Boolean(error.passportNumber)} aria-describedby={error.passportNumber ? id('passport-error') : undefined} data-testid={`input-traveler-passport-${index}`} />
                  </span>
                  {error.passportNumber && <small className="traveler-error" id={id('passport-error')}>{t(error.passportNumber)}</small>}
                </label>
                <label className="rental-field" htmlFor={id('birth')}>
                  <span className="field-label">{t('dateOfBirth')}</span>
                  <span className="rental-input-wrap">
                    <CalendarDays size={17} aria-hidden="true" />
                    <input id={id('birth')} type="date" dir="ltr" min={range.min} max={range.max} value={traveler.dateOfBirth} onChange={(e) => update(index, 'dateOfBirth', e.target.value)}
                      aria-invalid={Boolean(error.dateOfBirth)} aria-describedby={error.dateOfBirth ? id('birth-error') : undefined} data-testid={`input-traveler-birth-${index}`} />
                  </span>
                  {error.dateOfBirth && <small className="traveler-error" id={id('birth-error')}>{t(error.dateOfBirth)}</small>}
                </label>
              </div>
            </fieldset>
          );
        })}

        <p className={`form-message${shown && !valid ? ' visible' : ''}`} role={shown && !valid ? 'alert' : 'status'}>{shown && !valid ? t('tpFixTravelers') : ' '}</p>

        <div className="step-actions">
          <button className="back-button" type="button" onClick={onBack}><ArrowLeft className="rtl:-scale-x-100" size={17} /> {t('tpBackToFlights')}</button>
          <button className="search-button car-continue" type="submit" data-testid="button-continue-to-seats">
            <span>{t('tpContinueSeats')}</span><ArrowRight className="rtl:-scale-x-100" size={20} />
          </button>
        </div>
      </form>
    </section>
  );
}
