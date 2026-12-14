import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { deadlinesFor, type DeadlineProfile } from '@/lib/tax/deadlines'
import { REMINDER_LOCALE, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { cancelReminder, createReminder, listReminders } from '@/lib/si-msk/reminders'
import { cleanReminderText, formatLocal, localToUtc, reminderTimeOk } from '@/lib/si-msk/reminders-core'
import { safeInternalHref, type MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * Etap 4 MiSKi-asystentki: MiSKa jako księgowa.
 * - co_dzis: „Co dziś muszę zrobić?” – terminy podatkowe i ZUS (wg profilu firmy), podatki od księgowej, należności po terminie,
 *   zakupy do zapłaty w 7 dni, szkice ze zdjęć do zatwierdzenia, przypomnienia osoby. Tylko odczyt.
 * - przypomnienie: „przypomnij mi 18. o ZUS” – zapis od razu (własne przypomnienie, w czacie „Cofnij”), lista i odwołanie.
 * Firma i osoba zawsze z sesji. Plik identyczny w PL, SK i UA (opisy dla modelu po polsku).
 */

const iso = (d: Date) => d.toISOString().slice(0, 10)
const money = (n: number, cur: string) => `${n.toFixed(2)} ${cur}`

export async function profileOf(supabase: SupabaseClient, companyId: string, year: number): Promise<DeadlineProfile | null> {
  const { data: c } = await supabase.from('companies').select('id, name, legal_form, tax_form, vat_payer, accounting_records').eq('id', companyId).maybeSingle()
  if (!c) return null
  const [inv, emp, pit, cit] = await Promise.all([
    supabase.from('invoice_settings').select('jpk_period').eq('company_id', companyId).maybeSingle(),
    supabase.from('employees').select('id').eq('company_id', companyId).limit(1),
    supabase.from('pit_settings').select('settlement_period').eq('company_id', companyId).eq('year', year).maybeSingle(),
    supabase.from('cit_settings').select('method').eq('company_id', companyId).eq('year', year).maybeSingle(),
  ])
  return {
    id: String(c.id),
    name: String(c.name ?? ''),
    legal_form: (c.legal_form as string | null) ?? null,
    tax_form: (c.tax_form as string | null) ?? null,
    vat_payer: c.vat_payer !== false,
    jpk_period: inv.data?.jpk_period === 'K' ? 'K' : 'M',
    accounting_records: (c.accounting_records as string | null) ?? null,
    hasEmployees: !!emp.data?.length,
    pitQuarterly: !pit.error && pit.data?.settlement_period === 'quarterly',
    citQuarterly: !cit.error && cit.data?.method === 'quarterly',
  }
}

/** Suma kwot w podziale na waluty: „1200.00 PLN + 50.00 EUR”. */
function sums(rows: { amount: number; currency: string }[]): string {
  const by = new Map<string, number>()
  for (const r of rows) by.set(r.currency || '', (by.get(r.currency || '') ?? 0) + r.amount)
  return [...by.entries()].map(([c, v]) => money(v, c)).join(' + ')
}

export async function agendaText(
  supabase: SupabaseClient,
  o: { companyId: string; userId: string; sections: readonly string[]; days: number },
  now = new Date(),
): Promise<string> {
  const today = iso(now)
  const until = iso(new Date(now.getTime() + o.days * 86400000))
  const week = iso(new Date(now.getTime() + 7 * 86400000))
  const out: string[] = [`Dziś ${today}. Sprawy do ${until}:`]
  const part = async (title: string, fn: () => Promise<string[]>) => {
    try {
      const lines = await fn()
      out.push('', `## ${title}`, ...(lines.length ? lines : ['nic']))
    } catch (e) {
      out.push('', `## ${title}`, `brak danych (${(e as Error).message.slice(0, 80)})`)
    }
  }

  if (o.sections.includes('taxes')) {
    await part('Terminy podatkowe i ZUS (z profilu firmy)', async () => {
      const p = await profileOf(supabase, o.companyId, now.getUTCFullYear())
      if (!p) return []
      return deadlinesFor(p, today, until)
        .slice(0, 12)
        .map(d => `- ${d.date}: ${d.label}${d.period ? ` (za ${d.period})` : ''}`)
    })
    await part('Podatki i składki do zapłaty od księgowej', async () => {
      const { data, error } = await supabase
        .from('tax_obligations')
        .select('tax_type, month, amount, paid_amount, due_date, status')
        .eq('company_id', o.companyId)
        .not('sent_at', 'is', null)
        .in('status', ['pending', 'overdue', 'partially_paid'])
        .order('due_date')
        .limit(10)
      if (error) throw error
      return (data ?? []).map(t => {
        const left = Number(t.amount || 0) - Number(t.paid_amount || 0)
        return `- ${t.tax_type} za ${t.month}: ${left.toFixed(2)}, termin ${t.due_date}${t.due_date && t.due_date < today ? ' – PO TERMINIE' : ''}`
      })
    })
  }

  if (o.sections.includes('sales')) {
    await part('Należności po terminie (faktury sprzedaży)', async () => {
      const { data, error } = await supabase
        .from('sales_invoices')
        .select('id, number, buyer_name, gross_total, paid_amount, currency, due_date')
        .eq('company_id', o.companyId)
        .eq('status', 'issued')
        .neq('payment_status', 'paid')
        .lt('due_date', today)
        .order('due_date')
        .limit(500)
      if (error) throw error
      const rows = (data ?? []).map(r => ({ ...r, amount: Number(r.gross_total || 0) - Number(r.paid_amount || 0), currency: String(r.currency ?? '') })).filter(r => r.amount > 0.009)
      if (!rows.length) return []
      return [
        `${rows.length} szt., razem ${sums(rows)}. Najstarsze:`,
        ...rows.slice(0, 5).map(r => `- ${r.number} – ${r.buyer_name ?? '?'}: ${money(r.amount, r.currency)}, termin ${r.due_date}, link /invoices/sales/${r.id}`),
      ]
    })
  }

  if (o.sections.includes('costs')) {
    await part('Zakupy do zapłaty w 7 dni', async () => {
      const { data, error } = await supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, seller_name, gross_amount, paid_amount, currency, due_date')
        .eq('company_id', o.companyId)
        .eq('subject_type', 'Subject2')
        .neq('review_status', 'hidden')
        .neq('payment_status', 'paid')
        .gte('due_date', today)
        .lte('due_date', week)
        .order('due_date')
        .limit(200)
      if (error) throw error
      const rows = (data ?? []).map(r => ({ ...r, amount: Number(r.gross_amount || 0) - Number(r.paid_amount || 0), currency: String(r.currency ?? '') })).filter(r => r.amount > 0.009)
      if (!rows.length) return []
      return [`${rows.length} szt., razem ${sums(rows)}:`, ...rows.slice(0, 5).map(r => `- ${r.due_date}: ${r.seller_name ?? '?'} ${r.invoice_number ?? ''} – ${money(r.amount, r.currency)}`)]
    })
    await part('Do zatwierdzenia', async () => {
      const { count, error } = await supabase
        .from('ksef_imported_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', o.companyId)
        .eq('photo_review_status', 'pending')
      if (error) throw error
      return count ? [`- ${count} szkiców ze zdjęć / paragonów czeka na „Zatwierdź” (kafelek „Faktury i paragony ze zdjęć”, link /invoices?tab=purchases)`] : []
    })
  }

  await part('Przypomnienia tej osoby', async () => {
    const list = await listReminders(supabase, o.userId, 10)
    return list.filter(r => r.remind_at.slice(0, 10) <= until).map(r => `- ${formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)}: ${r.text}`)
  })
  return out.join('\n')
}

export function agendaTools(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  sections: readonly string[]
  actions: MiskaAssistantAction[]
}) {
  const { supabase, actions } = o
  return {
    co_dzis: tool({
      description:
        'Plan dnia tej osoby w TEJ firmie: terminy podatkowe i ZUS z profilu firmy, podatki do zapłaty od księgowej, faktury sprzedaży po terminie, zakupy do zapłaty w 7 dni, ' +
        'szkice do zatwierdzenia i przypomnienia osoby. Użyj przy „co dziś muszę zrobić”, „co mnie czeka”, „jakie mam terminy w tym tygodniu”, „o czym mam pamiętać”. ' +
        'Odpowiedz krótko: najpierw najpilniejsze (po terminie, dziś, jutro), kwoty zaokrąglone; zaproponuj jedną akcję (np. otwórz należności).',
      inputSchema: z.object({ dni: z.number().int().min(1).max(60).optional().nullable().describe('Ile dni naprzód; domyślnie 14') }),
      execute: async ({ dni }) => agendaText(supabase, { companyId: o.companyId, userId: o.userId, sections: o.sections, days: dni ?? 14 }),
    }),
    przypomnienie: tool({
      description:
        'Ustawia, pokazuje albo odwołuje OSOBISTE przypomnienie tej osoby („przypomnij mi 18. o ZUS”, „przypomnij jutro o 9, żeby zadzwonić do Kowalskiego”, „jakie mam przypomnienia”, „odwołaj przypomnienie o ZUS”). ' +
        'Przypomnienie przyjdzie jako powiadomienie (push) i w czacie MiSKi. Datę policz z dzisiejszej daty z instrukcji. Bez godziny = 08:00. Po ustawieniu powiedz krótko, kiedy przypomnisz.',
      inputSchema: z.object({
        akcja: z.enum(['ustaw', 'lista', 'odwolaj']),
        tekst: z.string().max(300).optional().nullable().describe('O czym przypomnieć – krótko, w języku osoby'),
        data: z.string().optional().nullable().describe('RRRR-MM-DD (dla „ustaw”)'),
        godzina: z.string().optional().nullable().describe('GG:MM w czasie lokalnym; puste = 08:00'),
        id: z.string().optional().nullable().describe('id przypomnienia z listy (dla „odwolaj”)'),
        link: z.string().optional().nullable().describe('Opcjonalnie ekran aplikacji, którego dotyczy (ścieżka z „/”)'),
      }),
      execute: async ({ akcja, tekst, data, godzina, id, link }) => {
        if (akcja === 'lista') {
          const list = await listReminders(supabase, o.userId)
          return list.length ? list.map(r => `- id ${r.id}: ${formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)} – ${r.text}`).join('\n') : 'Brak zaplanowanych przypomnień.'
        }
        if (akcja === 'odwolaj') {
          if (!id) return { ok: false, blad: 'Najpierw pobierz listę (akcja „lista”) i podaj id.' }
          return (await cancelReminder(supabase, o.userId, id)) ? { ok: true } : { ok: false, blad: 'Nie ma takiego zaplanowanego przypomnienia.' }
        }
        const text = cleanReminderText(tekst)
        if (!text) return { ok: false, blad: 'Brak treści przypomnienia – dopytaj, o czym przypomnieć.' }
        const at = data ? localToUtc(data, godzina, REMINDER_TZ) : null
        if (!at) return { ok: false, blad: 'Brak albo zła data – dopytaj, kiedy przypomnieć.' }
        if (!reminderTimeOk(at)) return { ok: false, blad: 'Ta chwila już minęła albo jest dalej niż za rok – dopytaj o datę.' }
        const r = await createReminder(supabase, { userId: o.userId, companyId: o.companyId, text, at, link: link ? safeInternalHref(link) : null })
        const when = formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)
        actions.push({ type: 'reminder', id: r.id, text: r.text, when })
        return { ok: true, kiedy: when, uwaga: 'Zapisane. W czacie jest przycisk „Cofnij”.' }
      },
    }),
  }
}
