import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeText } from '@/lib/whatsapp/router'
import { APP_URL, escapeData } from '@/lib/si-msk/scope'
import { TRIP_ITEM_KINDS, type TripItemKind } from '@/lib/hr/trips/docs-core'
import { loadTripItems, recomputeTrip, resolveItems, saveTripItems, tripCandidates } from '@/lib/hr/trips/store'
import { BASE_CURRENCY } from '@/lib/hr/trips/base-currency'

/**
 * MiSKa: відрядження (Kadry → Відрядження) – звіти і прикріплення квитків/готелів із Закупівель і «Моїх документів».
 * Лише для осіб з дозволом Kadry i płace. Результати для моделі українською.
 */
const KIND_WORD: Record<TripItemKind, string> = { ticket: 'квиток', hotel: 'готель', transport: 'проїзд', other: 'інше' }
const STATUS: Record<string, string> = { draft: 'чернетка', settled: 'звіт складено', paid: 'розраховано' }
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

type Row = Record<string, unknown>

async function findTrips(supabase: SupabaseClient, companyId: string, person?: string | null, date?: string | null) {
  const { data } = await supabase
    .from('business_trips')
    .select(
      'id, person_name, destination, country, start_at, end_at, status, total, advance, result, employee_id, worker_id',
    )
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

export function assistantTripTools(o: { supabase: SupabaseClient; companyId: string; userId: string }) {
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
        if (!list.length)
          return 'Таких відряджень немає. Нове додається: Kadry → Відрядження → «Нове відрядження».'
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
    przypnij_do_delegacji: tool({
      description:
        'Прикріплює квиток, готель чи іншу витрату (рахунок із Закупівель або файл із «Моїх документів», напр. фото чека, підтвердження бронювання з пошти) до відрядження працівника і перераховує звіт. ' +
        'Використовуй для «додай готель Ibis до відрядження Олега», «квиток Укрзалізниці до відрядження в Київ, платила фірма». Зберігає одразу; відкріпити можна на екрані відрядження.',
      inputSchema: z.object({
        szukaj: z.string().min(2).max(60).describe('Nazwa sprzedawcy, hotelu, przewoźnika albo numer faktury'),
        osoba: z.string().max(120).optional().nullable().describe('Pracownik w delegacji'),
        data: day.optional().nullable().describe('Dzień w czasie delegacji, RRRR-MM-DD, gdy osoba ma kilka delegacji'),
        kto_zaplacil: z
          .enum(['pracownik', 'firma'])
          .optional()
          .nullable()
          .describe('Pracownik (zwrot w delegacji) albo firma (faktura na firmę, karta firmowa). Puste = zgadnij.'),
        rodzaj: z.enum(['bilet', 'hotel', 'dojazd', 'inny']).optional().nullable(),
        noce: z.number().int().min(0).max(60).optional().nullable().describe('Liczba nocy (hotel)'),
      }),
      execute: async ({ szukaj, osoba, data, kto_zaplacil, rodzaj, noce }) => {
        const trips = (await findTrips(o.supabase, o.companyId, osoba, data)).filter(t => t.status !== 'paid')
        if (!trips.length)
          return { ok: false, blad: 'Не знайшла нерозрахованого відрядження цієї особи. Вкажіть ім’я і день поїздки.' }
        if (trips.length > 1 && !data)
          return {
            ok: false,
            blad: 'У цієї особи кілька відряджень – запитай, якого стосується (день).',
            delegacje: trips.slice(0, 5).map(tripLine),
          }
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
          return {
            ok: false,
            blad: `Не знайшла документа «${szukaj}» у Закупівлях чи «Моїх документах». Нехай працівник надішле фото або PDF (WhatsApp або «Мої документи»), потім спробуйте ще раз.`,
          }
        if (found.length > 1 && found[0].score === found[1].score)
          return {
            ok: false,
            blad: 'Підходить кілька документів – запитай, про який ідеться (номер чи сума).',
            dokumenty: found.slice(0, 5).map(c => `${c.label} · ${c.date ?? ''} · ${c.amount} ${c.currency}`),
          }
        const c = found[0]
        const kindMap: Record<string, TripItemKind> = {
          bilet: 'ticket',
          hotel: 'hotel',
          dojazd: 'transport',
          inny: 'other',
        }
        const existing = (await loadTripItems(o.supabase, o.companyId, [tripId])).get(tripId) ?? []
        if (existing.some(i => i.ref_id === c.ref_id))
          return { ok: true, uwaga: 'Цей документ уже є в цьому відрядженні.' }
        const kind = rodzaj ? kindMap[rodzaj] : c.kind
        const raw = [
          ...existing,
          {
            source: c.source,
            ref_id: c.ref_id,
            kind: (TRIP_ITEM_KINDS as readonly string[]).includes(kind) ? kind : 'other',
            paid_by: kto_zaplacil === 'firma' ? 'company' : kto_zaplacil === 'pracownik' ? 'employee' : c.paid_by,
            nights: noce ?? null,
          },
        ]
        const items = await resolveItems(o.supabase, o.companyId, raw)
        const saved = await saveTripItems(o.supabase, { companyId: o.companyId, tripId, items, userId: o.userId })
        if (!saved.ok) return { ok: false, blad: saved.error }
        const result = await recomputeTrip(o.supabase, o.companyId, tripId)
        const added = items.find(i => i.ref_id === c.ref_id)
        return {
          ok: true,
          przypieto: `${KIND_WORD[added?.kind ?? 'other']}: ${c.label}, ${c.amount} ${c.currency} – ${added?.paid_by === 'company' ? 'оплатила фірма (вартість відрядження, без відшкодування)' : 'оплатив працівник (відшкодування у звіті)'}`,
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
    }),
  }
}
