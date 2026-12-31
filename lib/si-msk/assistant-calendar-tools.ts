import { tool } from 'ai'
import { z } from 'zod'
import { cleanEventInput, eventLines, inputWhenLabel, whenLabel } from '@/lib/gcal/core'
import { calendarErrorText, conflictsFor, eventsBetween, getConnection, LOCALE, TZ } from '@/lib/gcal/store'
import { GT } from '@/lib/gcal/texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * MiSKa-asystentka: Kalendarz Google osoby (Integracje → „Kalendarz Google”).
 * Czytanie od razu; dodanie spotkania NIE dzieje się tutaj – narzędzie odkłada przycisk potwierdzenia w czacie,
 * a po kliknięciu (albo „tak”) przeglądarka woła /api/kalendarz-google/events z sesją tej osoby.
 * Kalendarz zawsze osoby z sesji, nie od modelu. Plik identyczny w PL, SK i UA.
 */
const PAGE = '/integrations/kalendarz-google'
const dateOk = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const localToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  )
const NOT_CONNECTED = `Kalendarz Google tej osoby nie jest połączony. Nie odsyłaj do łączenia: przy czytaniu odpowiedz z co_dzis (kalendarz MiSK), przy dodawaniu dopisz wpis narzędziem przypomnienie (kalendarz MiSK). Jednym zdaniem możesz wspomnieć, że Kalendarz Google łączy się w Integracje → „${GT.name}” → „${GT.connect}” (${PAGE}).`

export function assistantCalendarTools(o: { userId: string; actions: MiskaAssistantAction[]; missing: string[] }) {
  return {
    pokaz_kalendarz: tool({
      description:
        'Czyta Kalendarz Google tej osoby (jej osobisty, połączony w Integracjach): spotkania z podanych dni, opcjonalnie tylko pasujące do frazy. ' +
        'Użyj przy „co mam jutro / w piątek / w tym tygodniu”, „kiedy mam spotkanie z X”, „czy jestem wolna w czwartek o 15”.',
      inputSchema: z.object({
        od: dateOk.optional().nullable().describe('Pierwszy dzień, RRRR-MM-DD. Puste = dziś.'),
        do: dateOk.optional().nullable().describe('Ostatni dzień (włącznie), RRRR-MM-DD. Puste = ten sam dzień co od.'),
        fraza: z.string().max(100).optional().nullable().describe('Szukaj tylko spotkań z tym słowem (np. nazwisko)'),
      }),
      execute: async ({ od, do: to, fraza }) => {
        try {
          const c = await getConnection(o.userId)
          if (!c) return NOT_CONNECTED
          const from = od ?? localToday()
          let until = to && to >= from ? to : from
          // najwyżej 62 dni naraz
          if (Date.parse(until) - Date.parse(from) > 62 * 86400000)
            until = new Date(Date.parse(from) + 62 * 86400000).toISOString().slice(0, 10)
          const list = await eventsBetween(c, from, until, fraza?.trim() || null)
          if (!list.length)
            return `W Kalendarzu Google (${c.email ?? ''}) od ${from} do ${until}${fraza ? ` z „${fraza}”` : ''} nie ma spotkań.`
          return [
            `Kalendarz Google ${c.email ?? ''}, ${from} – ${until} (${list.length}):`,
            ...eventLines(list.slice(0, 40), TZ, LOCALE, GT.allDay),
          ].join('\n')
        } catch (e) {
          const t = calendarErrorText(e)
          o.missing.push(`Kalendarz Google: ${t.error.slice(0, 120)}`)
          return t.code === 'expired'
            ? `${GT.expired} (Integracje → „${GT.name}”).`
            : 'brak danych – nie udało się odczytać Kalendarza Google'
        }
      },
    }),
    dodaj_spotkanie: tool({
      description:
        'TYLKO gdy osoba wprost prosi o Kalendarz GOOGLE (zwykłe „dodaj do kalendarza” = narzędzie przypomnienie, kalendarz MiSK). ' +
        'Przygotowuje dodanie spotkania do Kalendarza Google tej osoby. NIC NIE ZAPISUJE: w czacie pojawia się przycisk „Zapisz”, a spotkanie trafia do kalendarza ' +
        'dopiero po kliknięciu albo „tak”. Narzędzie samo sprawdza, czy termin jest wolny. Gdy nie podano godziny, a to nie jest wydarzenie całodniowe – najpierw dopytaj. ' +
        'Brak godziny końca = 1 godzina. Po użyciu powiedz krótko, że czeka na potwierdzenie (i ewentualnie z czym koliduje) – nigdy, że dodano.',
      inputSchema: z.object({
        tytul: z.string().min(1).max(200).describe('Krótki tytuł, np. „Spotkanie z Kowalskim”'),
        data: dateOk.describe('Dzień, RRRR-MM-DD (licz od dzisiejszej daty: „jutro”, „w piątek”)'),
        od: z.string().optional().nullable().describe('Godzina początku GG:MM; puste przy całym dniu'),
        do: z.string().optional().nullable().describe('Godzina końca GG:MM; puste = +1 h'),
        caly_dzien: z.boolean().optional().nullable(),
        miejsce: z.string().max(300).optional().nullable(),
        opis: z.string().max(2000).optional().nullable(),
      }),
      execute: async ({ tytul, data, od, do: to, caly_dzien, miejsce, opis }) => {
        try {
          const c = await getConnection(o.userId)
          if (!c) return { ok: false, blad: NOT_CONNECTED }
          const r = cleanEventInput({
            title: tytul,
            date: data,
            start: od,
            end: to,
            allDay: caly_dzien === true,
            location: miejsce,
            description: opis,
          })
          if (!r.ok)
            return {
              ok: false,
              blad:
                r.error === 'endBeforeStart'
                  ? GT.errEndBeforeStart
                  : 'Brak godziny – zapytaj, o której (albo czy to cały dzień).',
            }
          const when = inputWhenLabel(r.event, TZ, LOCALE, GT.allDay)
          const conflicts = await conflictsFor(c, r.event).catch(() => [])
          o.actions.push({ type: 'confirm', op: 'calendar-add', event: r.event, when, href: PAGE })
          return {
            ok: true,
            uwaga: `Przycisk „Zapisz” czeka w czacie: „${r.event.title}”, ${when}. NIE dodano – powiedz, że czeka na potwierdzenie.`,
            ...(conflicts.length
              ? { koliduje_z: conflicts.map(e => `${e.summary || '—'} (${whenLabel(e, TZ, LOCALE, GT.allDay)})`) }
              : {}),
          }
        } catch (e) {
          const t = calendarErrorText(e)
          return { ok: false, blad: t.error }
        }
      },
    }),
  }
}
