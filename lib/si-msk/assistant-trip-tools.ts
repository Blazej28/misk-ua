import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeText } from '@/lib/whatsapp/router'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { cardText } from '@/lib/si-msk/pending-writes-core'
import { prepareAndRun, withTarget, type TargetedWrite } from '@/lib/si-msk/pending-target'
import { APP_URL, escapeData } from '@/lib/si-msk/scope'
import { TRIP_ITEM_KINDS, type TripItemKind } from '@/lib/hr/trips/docs-core'
import { loadTripItems, recomputeTrip, resolveItems, saveTripItems, tripCandidates } from '@/lib/hr/trips/store'
import { BASE_CURRENCY } from '@/lib/hr/trips/base-currency'

/**
 * MiSKa: delegacje (Kadry → Delegacje) – odczyt rozliczeń i przypinanie biletów/hoteli z Zakupów i Moich dokumentów.
 * Tylko dla osób z uprawnieniem Kadry i płace. Teksty dla modelu po polsku w PL.
 */
const KIND_WORD: Record<TripItemKind, string> = {
  ticket: 'квиток',
  hotel: 'готель',
  transport: 'проїзд',
  other: 'інше',
}
const STATUS: Record<string, string> = { draft: 'чернетка', settled: 'звіт складено', paid: 'розраховано' }
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

type Row = Record<string, unknown>

const TRIP_COLS =
  'id, person_name, destination, country, start_at, end_at, status, total, advance, result, employee_id, worker_id'

async function findTrips(supabase: SupabaseClient, companyId: string, person?: string | null, date?: string | null) {
  const { data } = await supabase
    .from('business_trips')
    .select(TRIP_COLS)
    .eq('company_id', companyId)
    .order('start_at', { ascending: false })
    .limit(200)
  let list = (data ?? []) as Row[]
  if (person) {
    const want = normalizeText(person)
    list = list.filter(t => {
      const n = normalizeText(String(t.person_name ?? ''))
      return n.includes(want) || want.split(' ').some(p => p.length > 2 && n.split(' ').includes(p))
    })
  }
  if (date) list = list.filter(t => String(t.start_at).slice(0, 10) <= date && String(t.end_at).slice(0, 10) >= date)
  return list
}

const tripLine = (t: Row) => {
  const r = (t.result ?? {}) as { toPay?: number; tripCost?: number }
  const toPay = Number(r.toPay ?? 0)
  return `${escapeData(String(t.person_name))}, ${escapeData(String(t.destination))} ${String(t.start_at).slice(0, 10)} – ${String(t.end_at).slice(0, 10)} (${STATUS[String(t.status)] ?? t.status}): витрати ${Number(t.total ?? 0).toFixed(2)} ${BASE_CURRENCY}, ${toPay >= 0 ? `доплатити ${toPay.toFixed(2)}` : `працівник повертає ${(-toPay).toFixed(2)}`} ${BASE_CURRENCY}`
}

interface PinArgs {
  szukaj: string
  osoba?: string | null
  data?: string | null
  kto_zaplacil?: 'pracownik' | 'firma' | null
  rodzaj?: 'bilet' | 'hotel' | 'dojazd' | 'inny' | null
  noce?: number | null
}
/** Dokument i delegacja ustalone przed pytaniem; kwota też, żeby zmieniony później dokument nie wszedł po cichu. */
interface PinTarget {
  trip_id: string
  source: 'purchase' | 'document'
  ref_id: string
  kind: TripItemKind
  paid_by: 'company' | 'employee'
  nights: number | null
  amount: number
  currency: string
}
const KIND_MAP: Record<string, TripItemKind> = { bilet: 'ticket', hotel: 'hotel', dojazd: 'transport', inny: 'other' }

/** Przypięcie dokumentu do delegacji: `prepare` znajduje oba rekordy, `runTarget` przypina dokładnie te (SEC-11). */
function pinWriter(o: { supabase: SupabaseClient; companyId: string; userId: string }): TargetedWrite<PinArgs> {
  return {
    prepare: async ({ szukaj, osoba, data, kto_zaplacil, rodzaj, noce }) => {
      const stop = (blad: string, more: Row = {}) => ({ result: { ok: false, blad, ...more } })
      const trips = (await findTrips(o.supabase, o.companyId, osoba, data)).filter(t => t.status !== 'paid')
      if (!trips.length) return stop('Nie znalazłam niewypłaconej delegacji tej osoby. Podaj imię i dzień wyjazdu.')
      if (trips.length > 1 && !data)
        return stop('Ta osoba ma kilka delegacji – zapytaj, której dotyczy (podaj dzień).', {
          delegacje: trips.slice(0, 5).map(tripLine),
        })
      const t = trips[0]
      const tripId = String(t.id)
      const personKey = t.employee_id ? `e:${t.employee_id}` : t.worker_id ? `w:${t.worker_id}` : null
      const found = await tripCandidates(o.supabase, {
        companyId: o.companyId,
        start: String(t.start_at).slice(0, 16),
        end: String(t.end_at).slice(0, 16),
        personKey,
        q: szukaj,
        tripId,
      })
      if (!found.length)
        return stop(
          `Nie znalazłam dokumentu „${szukaj}” w Zakupach ani w Moich dokumentach. Niech pracownik wyśle zdjęcie albo PDF (WhatsApp lub Moje dokumenty), potem spróbuj jeszcze raz.`,
        )
      if (found.length > 1 && found[0].score === found[1].score)
        return stop('Pasuje kilka dokumentów – zapytaj, o który chodzi (numer albo kwota).', {
          dokumenty: found.slice(0, 5).map(c => `${c.label} · ${c.date ?? ''} · ${c.amount} ${c.currency}`),
        })
      const c = found[0]
      const existing = (await loadTripItems(o.supabase, o.companyId, [tripId])).get(tripId) ?? []
      if (existing.some(i => i.ref_id === c.ref_id))
        return { result: { ok: true, uwaga: 'Ten dokument już jest w tej delegacji.' } }
      const wanted = rodzaj ? KIND_MAP[rodzaj] : c.kind
      const kind = (TRIP_ITEM_KINDS as readonly string[]).includes(wanted) ? wanted : 'other'
      const target: PinTarget = {
        trip_id: tripId,
        source: c.source,
        ref_id: c.ref_id,
        kind,
        paid_by: kto_zaplacil === 'firma' ? 'company' : kto_zaplacil === 'pracownik' ? 'employee' : c.paid_by,
        nights: noce ?? null,
        amount: c.amount,
        currency: c.currency,
      }
      return {
        question: AT.pw.tripPinDoc({
          kind: KIND_WORD[kind],
          label: cardText(c.label, 120),
          date: c.date ?? '',
          amount: `${c.amount.toFixed(2)} ${c.currency}`,
          trip: `${cardText(t.person_name, 80)}, ${cardText(t.destination, 80)} ${String(t.start_at).slice(0, 10)} – ${String(t.end_at).slice(0, 10)}`,
          company: target.paid_by === 'company',
        }),
        target: { ...target },
      }
    },
    runTarget: async (_a, raw) => {
      const c = raw as unknown as PinTarget
      const { data } = await o.supabase
        .from('business_trips')
        .select(TRIP_COLS)
        .eq('company_id', o.companyId)
        .eq('id', c.trip_id)
        .maybeSingle()
      const t = data as Row | null
      if (!t || t.status === 'paid') return { ok: false, blad: 'Tej delegacji już nie ma albo jest wypłacona.' }
      const existing = (await loadTripItems(o.supabase, o.companyId, [c.trip_id])).get(c.trip_id) ?? []
      if (existing.some(i => i.ref_id === c.ref_id))
        return { ok: true, uwaga: 'Цей документ уже є в цьому відрядженні.' }
      const items = await resolveItems(o.supabase, o.companyId, [
        ...existing,
        { source: c.source, ref_id: c.ref_id, kind: c.kind, paid_by: c.paid_by, nights: c.nights },
      ])
      const added = items.find(i => i.ref_id === c.ref_id)
      if (!added || added.amount !== c.amount || added.currency !== c.currency)
        return { ok: false, blad: 'Ten dokument zmienił się albo został usunięty. Poproś MiSKę jeszcze raz.' }
      const saved = await saveTripItems(o.supabase, {
        companyId: o.companyId,
        tripId: c.trip_id,
        items,
        userId: o.userId,
      })
      if (!saved.ok) return { ok: false, blad: saved.error }
      const result = await recomputeTrip(o.supabase, o.companyId, c.trip_id)
      return {
        ok: true,
        przypieto: `${KIND_WORD[added.kind]}: ${added.label}, ${added.amount} ${added.currency} – ${added.paid_by === 'company' ? 'zapłaciła firma (koszt podróży, bez zwrotu)' : 'zapłacił pracownik (zwrot w delegacji)'}`,
        delegacja: `${t.person_name}, ${t.destination}`,
        ...(result
          ? {
              rozliczenie:
                result.toPay >= 0
                  ? `доплатити ${result.toPay.toFixed(2)} ${BASE_CURRENCY}`
                  : `працівник повертає ${(-result.toPay).toFixed(2)} ${BASE_CURRENCY}`,
              pelny_koszt: `${result.tripCost.toFixed(2)} ${BASE_CURRENCY}`,
            }
          : {}),
        link: `${APP_URL}/hr/delegacje`,
      }
    },
  }
}

export function assistantTripTools(o: { supabase: SupabaseClient; companyId: string; userId: string }) {
  const pin = pinWriter(o)
  return {
    delegacje: tool({
      description:
        'Відрядження працівників (Kadry → Відрядження): хто, куди, коли, витрати, доплата чи повернення авансу, прикріплені квитки й готелі. ' +
        'Використовуй для «скільки доплатити Олегу за відрядження», «які відрядження в грудні», «чи є готель зі Львова у відрядженні».',
      inputSchema: z.object({
        osoba: z.string().max(120).optional().nullable().describe('Imię lub nazwisko pracownika'),
        data: day.optional().nullable().describe('Dzień w czasie delegacji, RRRR-MM-DD'),
      }),
      execute: async ({ osoba, data }) => {
        const list = (await findTrips(o.supabase, o.companyId, osoba, data)).slice(0, 10)
        if (!list.length) return 'Таких відряджень немає. Нове додається: Kadry → Відрядження → «Нове відрядження».'
        const items = await loadTripItems(
          o.supabase,
          o.companyId,
          list.map(t => String(t.id)),
        )
        return [
          `Відрядження (посилання: ${APP_URL}/hr/delegacje):`,
          ...list.map(t => {
            const its = items.get(String(t.id)) ?? []
            return (
              `- ${tripLine(t)}` +
              (its.length
                ? `; документи: ${its.map(i => `${KIND_WORD[i.kind]} ${escapeData(i.label)} ${i.amount} ${i.currency} (${i.paid_by === 'company' ? 'оплатила фірма' : 'оплатив працівник'})`).join('; ')}`
                : '; без прикріплених документів')
            )
          }),
        ].join('\n')
      },
    }),
    przypnij_do_delegacji: withTarget(
      tool({
        description:
          'Przypina bilet, hotel albo inny koszt (fakturę z Zakupów albo plik z Moich dokumentów, np. zdjęcie paragonu, potwierdzenie rezerwacji z maila) do delegacji pracownika i przelicza rozliczenie. ' +
          'Użyj przy „dopisz hotel Ibis do delegacji Marka”, „bilet Ryanair do delegacji do Berlina, płaciła firma”. Zapis po potwierdzeniu osoby; odpiąć można na ekranie delegacji.',
        inputSchema: z.object({
          szukaj: z.string().min(2).max(60).describe('Nazwa sprzedawcy, hotelu, przewoźnika albo numer faktury'),
          osoba: z.string().max(120).optional().nullable().describe('Pracownik w delegacji'),
          data: day
            .optional()
            .nullable()
            .describe('Dzień w czasie delegacji, RRRR-MM-DD, gdy osoba ma kilka delegacji'),
          kto_zaplacil: z
            .enum(['pracownik', 'firma'])
            .optional()
            .nullable()
            .describe('Pracownik (zwrot w delegacji) albo firma (faktura na firmę, karta firmowa). Puste = zgadnij.'),
          rodzaj: z.enum(['bilet', 'hotel', 'dojazd', 'inny']).optional().nullable(),
          noce: z.number().int().min(0).max(60).optional().nullable().describe('Liczba nocy (hotel)'),
        }),
        execute: async (a): Promise<unknown> => prepareAndRun(pin, a),
      }),
      pin,
    ),
  }
}
