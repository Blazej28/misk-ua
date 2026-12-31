import { leftToPay } from '@/lib/invoicing/due'
import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { deadlinesFor, type DeadlineProfile } from '@/lib/tax/deadlines'
import { cardText } from '@/lib/si-msk/pending-writes-core'
import { withTarget, type WriteTarget } from '@/lib/si-msk/pending-target'
import { AT, REMINDER_LOCALE, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { cancelReminder, createReminder, listReminders } from '@/lib/si-msk/reminders'
import { cleanReminderText, formatLocal, localToUtc, reminderTimeOk } from '@/lib/si-msk/reminders-core'
import { safeInternalHref, type MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { todayInCountry } from '@/lib/today'

/**
 * Etap 4 MiSKi-asystentki: MiSKa jako księgowa.
 * - co_dzis: „Co dziś muszę zrobić?” – terminy podatkowe i ZUS (wg profilu firmy), podatki od księgowej, należności po terminie,
 *   zakupy do zapłaty w 7 dni, szkice ze zdjęć do zatwierdzenia, przypomnienia osoby. Tylko odczyt.
 * - przypomnienie: „przypomnij mi 18. o ZUS” – zapis od razu (własne przypomnienie, w czacie „Cofnij”), lista i odwołanie.
 * Firma i osoba zawsze z sesji. Plik identyczny w PL, SK i UA (opisy dla modelu po polsku).
 */

const money = (n: number, cur: string) => `${n.toFixed(2)} ${cur}`

export async function profileOf(
  supabase: SupabaseClient,
  companyId: string,
  year: number,
): Promise<DeadlineProfile | null> {
  const { data: c } = await supabase
    .from('companies')
    .select('id, name, legal_form, tax_form, ryczalt_rate, vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  if (!c) return null
  const [emp, cit] = await Promise.all([
    supabase.from('employees').select('id').eq('company_id', companyId).limit(1),
    supabase.from('cit_settings').select('method').eq('company_id', companyId).eq('year', year).maybeSingle(),
  ])
  return {
    id: String(c.id),
    name: String(c.name ?? ''),
    legal_form: (c.legal_form as string | null) ?? null,
    tax_form: (c.tax_form as string | null) ?? null,
    ryczalt_rate: (c.ryczalt_rate as number | null) ?? null,
    vat_payer: c.vat_payer !== false,
    hasEmployees: (emp.data ?? []).length > 0,
    citQuarterly: cit.data?.method === 'quarterly',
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
  const today = todayInCountry(now)
  const until = todayInCountry(new Date(now.getTime() + o.days * 86400000))
  const week = todayInCountry(new Date(now.getTime() + 7 * 86400000))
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
    await part('Terminy podatkowe i ЄСВ (z profilu firmy)', async () => {
      const p = await profileOf(supabase, o.companyId, now.getUTCFullYear())
      if (!p) return []
      return deadlinesFor(p, today, until)
        .slice(0, 12)
        .map(d => `- ${d.date}: ${d.label}${d.period ? ` (za ${d.period})` : ''}`)
    })
    await part('Obowiązki firmy z terminem (np. zgłoszenia po założeniu spółki)', async () => {
      const { data, error } = await supabase
        .from('company_obligations')
        .select('rule_code, title, due_date, status')
        .eq('company_id', o.companyId)
        .in('status', ['todo', 'needs_review', 'reported'])
        .not('due_date', 'is', null)
        .lte('due_date', until)
        .order('due_date')
        .limit(12)
      if (error) throw error
      return (data ?? []).map(
        t =>
          `- ${t.due_date}: ${t.title || t.rule_code}${t.status === 'reported' ? ' (zgłoszone jako zrobione, bez dowodu)' : t.due_date < today ? ' – PO TERMINIE' : ''}`,
      )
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
      return withEffectiveDue(data).map(t => {
        const left = Number(t.amount || 0) - Number(t.paid_amount || 0)
        return `- ${t.tax_type} za ${t.month}: ${left.toFixed(2)}, termin ${t.due_date}${t.due_date && t.due_date < today ? ' – PO TERMINIE' : ''}`
      })
    })
  }

  if (o.sections.includes('sales')) {
    await part('Należności po terminie (faktury sprzedaży)', async () => {
      const { data, error } = await supabase
        .from('sales_invoices')
        .select('id, number, buyer_name, gross_total, corrections_total, paid_amount, currency, due_date')
        .eq('company_id', o.companyId)
        .eq('status', 'issued')
        .neq('payment_status', 'paid')
        .lt('due_date', today)
        .order('due_date')
        .limit(500)
      if (error) throw error
      const rows = (data ?? [])
        .map(r => ({
          ...r,
          amount: leftToPay(r),
          currency: String(r.currency ?? ''),
        }))
        .filter(r => r.amount > 0.009)
      if (!rows.length) return []
      return [
        `${rows.length} szt., razem ${sums(rows)}. Najstarsze:`,
        ...rows
          .slice(0, 5)
          .map(
            r =>
              `- ${r.number} – ${r.buyer_name ?? '?'}: ${money(r.amount, r.currency)}, termin ${r.due_date}, link /invoices/sales/${r.id}`,
          ),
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
        .not('review_status', 'in', '(hidden,rejected)')
        .neq('payment_status', 'paid')
        .gte('due_date', today)
        .lte('due_date', week)
        .order('due_date')
        .limit(200)
      if (error) throw error
      const rows = (data ?? [])
        .map(r => ({
          ...r,
          amount: Number(r.gross_amount || 0) - Number(r.paid_amount || 0),
          currency: String(r.currency ?? ''),
        }))
        .filter(r => r.amount > 0.009)
      if (!rows.length) return []
      return [
        `${rows.length} szt., razem ${sums(rows)}:`,
        ...rows
          .slice(0, 5)
          .map(
            r => `- ${r.due_date}: ${r.seller_name ?? '?'} ${r.invoice_number ?? ''} – ${money(r.amount, r.currency)}`,
          ),
      ]
    })
    await part('Do zatwierdzenia', async () => {
      const { count, error } = await supabase
        .from('ksef_imported_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', o.companyId)
        .eq('photo_review_status', 'pending')
      if (error) throw error
      return count
        ? [
            `- ${count} szkiców ze zdjęć / paragonów czeka na „Zatwierdź” (kafelek „Faktury i paragony ze zdjęć”, link /invoices?tab=purchases)`,
          ]
        : []
    })
  }

  await part('Przypomnienia tej osoby', async () => {
    const list = await listReminders(supabase, o.userId, 10)
    return list
      .filter(r => todayInCountry(new Date(r.remind_at)) <= until)
      .map(r => `- ${formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)}: ${r.text}`)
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
      inputSchema: z.object({
        dni: z.number().int().min(1).max(60).optional().nullable().describe('Ile dni naprzód; domyślnie 14'),
      }),
      execute: async ({ dni }) =>
        agendaText(supabase, { companyId: o.companyId, userId: o.userId, sections: o.sections, days: dni ?? 14 }),
    }),
    przypomnienie: withTarget(
      tool({
        description:
          'Kalendarz MiSK (wewnętrzny, panel kalendarza na ekranie) i przypomnienia tej osoby: dopisuje, pokazuje albo odwołuje wpis. ' +
          'DOMYŚLNE narzędzie do „dodaj / wpisz do kalendarza”, „dodaj spotkanie / zadanie dziś na 23:00”, „przypomnij mi 18. o ZUS”, „przypomnij jutro o 9, żeby zadzwonić do Kowalskiego”, ' +
          '„jakie mam przypomnienia”, „odwołaj przypomnienie o ZUS”. Wpis od razu widać w panelu kalendarza („Zadania w tym tygodniu”, fioletowa kropka w dniu), a o tej porze przyjdzie powiadomienie (push) i wiadomość w czacie MiSKi. ' +
          'NIE wymaga Kalendarza Google. Datę policz z dzisiejszej daty z instrukcji. Bez godziny = 08:00 (przy spotkaniu najpierw dopytaj o godzinę). ' +
          'Wpis zapisuje się po potwierdzeniu osoby na karcie w czacie.',
        inputSchema: z.object({
          akcja: z.enum(['ustaw', 'lista', 'odwolaj']),
          tekst: z
            .string()
            .max(300)
            .optional()
            .nullable()
            .describe('Treść wpisu – krótko, w języku osoby (np. „Spotkanie z Kowalskim”)'),
          data: z.string().optional().nullable().describe('RRRR-MM-DD (dla „ustaw”)'),
          godzina: z.string().optional().nullable().describe('GG:MM w czasie lokalnym; puste = 08:00'),
          id: z.string().optional().nullable().describe('id przypomnienia z listy (dla „odwolaj”)'),
          link: z
            .string()
            .optional()
            .nullable()
            .describe('Opcjonalnie ekran aplikacji, którego dotyczy (ścieżka z „/”)'),
        }),
        execute: async ({ akcja, tekst, data, godzina, id, link }) => {
          if (akcja === 'lista') {
            const list = await listReminders(supabase, o.userId)
            return list.length
              ? list
                  .map(r => `- id ${r.id}: ${formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)} – ${r.text}`)
                  .join('\n')
              : 'Brak zaplanowanych przypomnień.'
          }
          if (akcja === 'odwolaj') {
            if (!id) return { ok: false, blad: 'Najpierw pobierz listę (akcja „lista”) i podaj id.' }
            return (await cancelReminder(supabase, o.userId, id))
              ? { ok: true }
              : { ok: false, blad: 'Nie ma takiego zaplanowanego przypomnienia.' }
          }
          const text = cleanReminderText(tekst)
          if (!text) return { ok: false, blad: 'Brak treści przypomnienia – dopytaj, o czym przypomnieć.' }
          const at = data ? localToUtc(data, godzina, REMINDER_TZ) : null
          if (!at) return { ok: false, blad: 'Brak albo zła data – dopytaj, kiedy przypomnieć.' }
          if (!reminderTimeOk(at))
            return { ok: false, blad: 'Ta chwila już minęła albo jest dalej niż za rok – dopytaj o datę.' }
          const r = await createReminder(supabase, {
            userId: o.userId,
            companyId: o.companyId,
            text,
            at,
            link: link ? safeInternalHref(link) : null,
          })
          const when = formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE)
          actions.push({ type: 'reminder', id: r.id, text: r.text, when })
          return { ok: true, kiedy: when, uwaga: 'Zapisane. W czacie jest przycisk „Cofnij”.' }
        },
      }),
      {
        // Odwołanie: na karcie treść i termin przypomnienia, nie samo „odwołać?”
        prepare: async (a: { akcja: string; id?: string | null }) => {
          if (a.akcja !== 'odwolaj') return null
          if (!a.id) return { result: { ok: false, blad: 'Najpierw pobierz listę (akcja „lista”) i podaj id.' } }
          const r = (await listReminders(supabase, o.userId, 200)).find(x => x.id === a.id)
          if (!r) return { result: { ok: false, blad: 'Nie ma takiego zaplanowanego przypomnienia.' } }
          return {
            question: AT.pw.reminderCancelEntry(
              cardText(r.text, 200),
              formatLocal(r.remind_at, REMINDER_TZ, REMINDER_LOCALE),
            ),
            target: { id: r.id },
          }
        },
        runTarget: async (_a: { akcja: string; id?: string | null }, target: WriteTarget) =>
          (await cancelReminder(supabase, o.userId, String(target.id)))
            ? { ok: true }
            : { ok: false, blad: 'Nie ma takiego zaplanowanego przypomnienia.' },
      },
    ),
  }
}
