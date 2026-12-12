/**
 * POST /api/ai/chat in the GitHub Pages demo. A static site cannot keep the DeepSeek key secret, so no AI model is
 * called. The reply says so, and requests for flights, hotels or cars are answered with the same search functions
 * the assistant's tools use (lib/ai/flights.ts, lib/ai/catalog.ts), shown as the usual cards.
 */
import { NextResponse } from './shims/next-server.ts';
import { parseMessages } from '../../lib/ai/messages.ts';
import { findFlights, type FlightCard } from '../../lib/ai/flights.ts';
import { findCars, findHotels, type CarCard, type HotelCard } from '../../lib/ai/catalog.ts';
import { riyadhToday } from '../../lib/stays.ts';

const CITIES = [
  { en: 'Riyadh', iata: 'RUH', ar: 'الرياض', words: ['الرياض', 'رياض', 'riyadh'] },
  { en: 'Jeddah', iata: 'JED', ar: 'جدة', words: ['جدة', 'جده', 'jeddah', 'jiddah', 'jedda'] },
  { en: 'Dammam', iata: 'DMM', ar: 'الدمام', words: ['الدمام', 'دمام', 'dammam'] },
  { en: 'Madinah', iata: 'MED', ar: 'المدينة', words: ['المدينة', 'المدينه', 'madinah', 'medina', 'madina'] },
  { en: 'Abha', iata: 'AHB', ar: 'أبها', words: ['أبها', 'ابها', 'abha'] },
  { en: 'AlUla', iata: 'ULH', ar: 'العلا', words: ['العلا', 'alula', 'al ula', 'al-ula'] },
  { en: 'Taif', iata: 'TIF', ar: 'الطائف', words: ['الطائف', 'الطايف', 'taif'] },
  { en: 'Tabuk', iata: 'TUU', ar: 'تبوك', words: ['تبوك', 'tabuk'] },
  { en: 'Jazan', iata: 'GIZ', ar: 'جازان', words: ['جازان', 'جيزان', 'jazan', 'jizan'] },
];
type City = (typeof CITIES)[number];

/** Cities in the order they appear in the text ("من الرياض إلى جدة" gives Riyadh, then Jeddah). */
function citiesIn(text: string): City[] {
  const lower = text.toLowerCase();
  return CITIES
    .map((city) => ({ city, at: Math.min(...city.words.map((w) => { const i = lower.indexOf(w); return i < 0 ? Infinity : i; })) }))
    .filter((c) => c.at !== Infinity)
    .sort((a, b) => a.at - b.at)
    .map((c) => c.city);
}

const addDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

function dateIn(text: string): string | null {
  const exact = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (exact) return exact[1];
  const today = riyadhToday();
  if (/بكر[هة]|غد[اًا]?|tomorrow/i.test(text)) return addDays(today, 1);
  if (/اليوم|today/i.test(text)) return today;
  return null;
}

export async function demoChat(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { body = null; }
  const messages = parseMessages(body);
  if (typeof messages === 'string') return NextResponse.json({ success: false, error: messages, code: 'INVALID_MESSAGE' }, { status: 400 });

  const text = messages.at(-1)!.content;
  const ar = /[؀-ۿ]/.test(text);
  const cities = citiesIn(text);
  const wantsHotel = /فندق|فنادق|سكن|إقامة|اقامة|hotel|stay/i.test(text);
  const wantsCar = /سيار|تأجير|تاجير|\bcars?\b|rent/i.test(text);
  const wantsFlight = /رحل|طيران|طياره|طائرة|تذكر|حجز طير|flight|fly|plane|ticket/i.test(text) || (cities.length >= 2 && !wantsHotel && !wantsCar);

  const lines: string[] = [];
  let flights: FlightCard[] = [], hotels: HotelCard[] = [], cars: CarCard[] = [];
  const toolsUsed: string[] = [];

  if (wantsFlight) {
    if (cities.length < 2) {
      lines.push(ar ? 'حدّد مدينة الانطلاق والوصول، مثل: «رحلات من الرياض إلى جدة».' : 'Tell me where from and where to, e.g. "flights from Riyadh to Jeddah".');
    } else {
      const [from, to] = cities;
      toolsUsed.push('searchFlights');
      const asked = dateIn(text);
      let day = asked ?? riyadhToday();
      flights = await findFlights(from.iata, to.iata, day);
      // No date given: show the first day with flights in the next 60 days.
      for (let i = 1; !asked && !flights.length && i <= 60; i++) { day = addDays(riyadhToday(), i); flights = await findFlights(from.iata, to.iata, day); }
      if (flights.length) lines.push(ar ? `هذي الرحلات من ${from.ar} إلى ${to.ar} بتاريخ ${day}. اضغط على الرحلة لاختيار المقعد.` : `Flights from ${from.en} to ${to.en} on ${day}. Tap one to pick a seat.`);
      else lines.push(ar ? `ما فيه رحلات من ${from.ar} إلى ${to.ar}${asked ? ` بتاريخ ${asked}` : ' في الشهرين الجايين'}.` : `No flights from ${from.en} to ${to.en}${asked ? ` on ${asked}` : ' in the next two months'}.`);
    }
  }
  if (wantsHotel) {
    toolsUsed.push('searchHotels');
    const city = cities.at(-1);
    hotels = await findHotels({ city: city?.en });
    lines.push(hotels.length
      ? (ar ? `هذي فنادق${city ? ` في ${city.ar}` : ''} من ترحال.` : `Hotels${city ? ` in ${city.en}` : ''} on Tarhal.`)
      : (ar ? `ما فيه فنادق${city ? ` في ${city.ar}` : ''} في بيانات العرض.` : `No hotels${city ? ` in ${city.en}` : ''} in the demo data.`));
  }
  if (wantsCar) {
    toolsUsed.push('searchCars');
    const city = cities.at(-1);
    cars = await findCars({ city: city?.en });
    lines.push(cars.length
      ? (ar ? `هذي سيارات${city ? ` في ${city.ar}` : ''} متاحة للتأجير.` : `Cars${city ? ` in ${city.en}` : ''} available to rent.`)
      : (ar ? `ما فيه سيارات${city ? ` في ${city.ar}` : ''} في بيانات العرض.` : `No cars${city ? ` in ${city.en}` : ''} in the demo data.`));
  }

  const note = ar
    ? 'هذي نسخة العرض على GitHub Pages: ما فيها ذكاء اصطناعي لأن مفتاحه لازم يكون على خادم. أقدر أعرض لك من بيانات ترحال الرحلات (مثل: رحلات من الرياض إلى جدة) والفنادق (فنادق في جدة) والسيارات (سيارات في الرياض).'
    : 'This is the GitHub Pages demo: it has no AI model, because the key must stay on a server. I can show Tarhal flights (e.g. "flights from Riyadh to Jeddah"), hotels ("hotels in Jeddah") and cars ("cars in Riyadh").';
  const reply = lines.length ? `${lines.join('\n\n')}\n\n(${ar ? 'نسخة العرض: النتائج من بيانات ترحال بدون ذكاء اصطناعي' : 'Demo: results come from Tarhal data, without AI'})` : note;

  return NextResponse.json({ success: true, reply, truncated: false, toolsUsed, languageBlocked: false, flights, hotels, cars, searchedWeb: false, demo: true }, { headers: { 'Cache-Control': 'no-store' } });
}

/** /api/ai/guide and /api/ai/itinerary: the page shows its "assistant not configured" message. */
export function aiNotAvailable() {
  return NextResponse.json({ success: false, error: 'The AI assistant needs the server version of Tarhal; this GitHub Pages demo has no AI model.', code: 'AI_NOT_CONFIGURED' }, { status: 503 });
}
