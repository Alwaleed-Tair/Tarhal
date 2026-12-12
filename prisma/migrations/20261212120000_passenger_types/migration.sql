-- Passenger age groups; infants travel on an adult's lap without a seat.
CREATE TYPE "PassengerType" AS ENUM ('ADULT', 'CHILD', 'INFANT');

ALTER TABLE "BookingTraveler" ADD COLUMN "passengerType" "PassengerType" NOT NULL DEFAULT 'ADULT';
ALTER TABLE "BookingTraveler" ALTER COLUMN "seatId" DROP NOT NULL;
