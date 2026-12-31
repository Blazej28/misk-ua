import { generateTextTracked } from '@/lib/ai/tracked'
import { isDate, normTime } from './core'
import { TZ } from './store'
import { GT } from './texts'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt terminu z maila przez AI: zwykły mail („Dodaj do kalendarza” w Poczcie) i mail systemu rezerwacji (np. Booksy).
 * Model tylko podpowiada – spotkanie z Poczty zapisuje człowiek, a wizytę z maila rezerwacji zapisujemy tylko przy pełnych danych.
 * Plik identyczny w PL, SK i UA.
 */
const MODELS = [process.env.CALENDAR_AI_MODEL, AI_MODELS.fast, AI_MODELS.smart].filter(Boolean) as string[]

const todayLocal = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  )
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null

async function askJson(prompt: string): Promise<Record<string, unknown> | null> {
  for (const model of MODELS) {
    try {
      const { text } = await generateTextTracked(
        { source: 'calendar_extract' },
        {
          model,
          abortSignal: AbortSignal.timeout(25_000),
          maxOutputTokens: 500,
          prompt,
        },
      )
      const m = text.match(/\{[\s\S]*\}/)
      if (m) return JSON.parse(m[0]) as Record<string, unknown>
    } catch (e) {
      console.error('[kalendarz-google] AI', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}

export interface EventSuggestion {
  title: string | null
  date: string | null
  start: string | null
  end: string | null
  allDay: boolean
  location: string | null
  description: string | null
}

/** Termin spotkania z treści maila (albo zaznaczonego tekstu). Brak terminu = date null. */
export async function suggestEventFromText(o: {
  subject?: string | null
  from?: string | null
  text: string
}): Promise<EventSuggestion | null> {
  const j =
    await askJson(`Dziś jest ${todayLocal()} (strefa ${TZ}). Z poniższego maila wyciągnij JEDNO spotkanie / wydarzenie do kalendarza odbiorcy.
Temat: ${(o.subject ?? '').slice(0, 300)}
Od: ${(o.from ?? '').slice(0, 200)}
Treść:
"""${o.text.slice(0, 6000)}"""

Odpowiedz WYŁĄCZNIE jednym obiektem JSON:
{"title": krótki tytuł (język: ${GT.language}, np. „Spotkanie z Kowalskim”), "date": "RRRR-MM-DD"|null, "start": "GG:MM"|null, "end": "GG:MM"|null,
 "all_day": true|false, "location": miejsce albo link do spotkania online|null, "description": 1–2 zdania kontekstu|null}
Zasady: „jutro”, „w piątek” licz od dzisiejszej daty; gdy jest kilka terminów, wybierz ten potwierdzony albo najbliższy; gdy w mailu nie ma terminu – "date": null. Niczego nie wymyślaj.`)
  if (!j) return null
  const date = isDate(j.date) ? j.date : null
  const start = normTime(j.start)
  return {
    title: str(j.title, 200),
    date,
    start: date ? start : null,
    end: date && start ? normTime(j.end) : null,
    allDay: !!date && (j.all_day === true || !start),
    location: str(j.location, 300),
    description: str(j.description, 1000),
  }
}

export interface BookingMail {
  kind: 'new' | 'moved' | 'cancelled' | 'other'
  bookingId: string | null
  client: string | null
  phone: string | null
  service: string | null
  staff: string | null
  date: string | null
  start: string | null
  end: string | null
  /** Poprzedni termin przy przesunięciu, jeśli jest w mailu */
  oldDate: string | null
  oldStart: string | null
  place: string | null
}

/** Mail z systemu rezerwacji (Booksy i podobne): co się stało z wizytą i kiedy. */
export async function readBookingMail(o: { subject: string; from: string; text: string }): Promise<BookingMail | null> {
  const j =
    await askJson(`Dziś jest ${todayLocal()} (strefa ${TZ}). To mail z systemu rezerwacji wizyt (np. Booksy) do salonu / usługodawcy
(mógł zostać przekazany dalej – wtedy liczy się treść oryginału).
Temat: ${o.subject.slice(0, 300)}
Od: ${o.from.slice(0, 200)}
Treść:
"""${o.text.slice(0, 8000)}"""

Odpowiedz WYŁĄCZNIE jednym obiektem JSON:
{"kind": "new" (nowa rezerwacja) | "moved" (zmiana terminu) | "cancelled" (odwołanie) | "other" (wszystko inne: reklama, opinia, faktura, newsletter, przypomnienie bez zmiany),
 "booking_id": numer / identyfikator rezerwacji, jeśli jest|null, "client": imię i nazwisko klienta|null, "phone": telefon klienta|null,
 "service": nazwa usługi|null, "staff": pracownik / specjalista|null, "date": "RRRR-MM-DD" (termin wizyty – przy zmianie NOWY)|null,
 "start": "GG:MM"|null, "end": "GG:MM"|null (albo policz z czasu trwania usługi), "old_date": "RRRR-MM-DD"|null, "old_start": "GG:MM"|null,
 "place": nazwa lub adres salonu|null}
Niczego nie wymyślaj – czego nie ma w mailu, to null.`)
  if (!j) return null
  const kind = j.kind === 'new' || j.kind === 'moved' || j.kind === 'cancelled' ? j.kind : 'other'
  const date = isDate(j.date) ? j.date : null
  const start = normTime(j.start)
  return {
    kind,
    bookingId: str(j.booking_id, 100),
    client: str(j.client, 150),
    phone: str(j.phone, 40),
    service: str(j.service, 200),
    staff: str(j.staff, 100),
    date,
    start: date ? start : null,
    end: date && start ? normTime(j.end) : null,
    oldDate: isDate(j.old_date) ? j.old_date : null,
    oldStart: normTime(j.old_start),
    place: str(j.place, 200),
  }
}
