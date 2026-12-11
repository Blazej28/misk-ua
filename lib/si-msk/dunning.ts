import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { emailConfigured } from '@/lib/email/send'
import { AT, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { localParts } from '@/lib/si-msk/reminders-core'
import { addDays } from '@/lib/si-msk/cash-forecast-core'

/**
 * Etap 7 MiSKi: windykacja. MiSKa prowadzi należności według planu, który osoba zatwierdza raz (karta z „Zapisz”):
 * automatyczne przypomnienia o płatności z Ustawień faktur (X dni przed terminem i w wybrane dni po terminie –
 * wysyła je istniejący cron, z szablonu firmy). MiSKa pokazuje stan (kto zalega, ile przypomnień, komu brak e-maila),
 * proponuje wezwania do zapłaty (każde po „tak”), a „nie ponaglaj X” wstrzymuje przypomnienia (z „Cofnij”).
 * Plik identyczny w PL, SK i UA.
 */

export interface DunningPlan {
  enabled: boolean
  before: number
  after: number[]
}

export const DEMAND_AFTER_DAYS = 30
const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)

export function cleanPlan(p: { enabled: boolean; before?: number | null; after?: number[] | null }): DunningPlan {
  const before = Math.min(60, Math.max(0, Math.round(num(p.before ?? 3))))
  const after = [...new Set((p.after ?? [1, 7, 14]).map(n => Math.round(num(n))).filter(n => n > 0 && n <= 365))].sort((a, b) => a - b).slice(0, 10)
  return { enabled: !!p.enabled, before, after }
}

export async function dunningPlan(db: SupabaseClient, companyId: string): Promise<DunningPlan> {
  const { data } = await db.from('invoice_settings').select('reminders_enabled, reminder_before_days, reminder_after_days').eq('company_id', companyId).maybeSingle()
  return cleanPlan({ enabled: !!data?.reminders_enabled, before: (data?.reminder_before_days as number | null) ?? 3, after: (data?.reminder_after_days as number[] | null) ?? [1, 7, 14] })
}

interface Row {
  id: string
  number: string | null
  buyer_name: string | null
  buyer_email: string | null
  gross_total: number | string
  paid_amount: number | string | null
  currency: string | null
  due_date: string
  reminders_sent: number | null
  last_reminder_at: string | null
  reminders_disabled: boolean | null
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

export async function dunningStatusText(db: SupabaseClient, companyId: string, now = new Date()): Promise<string> {
  const today = localParts(now, REMINDER_TZ).date
  const plan = await dunningPlan(db, companyId)
  const { data, error } = await db
    .from('sales_invoices')
    .select('id, number, buyer_name, buyer_email, gross_total, paid_amount, currency, due_date, reminders_sent, last_reminder_at, reminders_disabled, kind')
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .neq('payment_status', 'paid')
    .neq('kind', 'PRO')
    .not('due_date', 'is', null)
    .gte('due_date', addDays(today, -400))
    .lte('due_date', addDays(today, 7))
    .order('due_date')
    .limit(1000)
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Row[]).map(r => ({ ...r, left: r2(num(r.gross_total) - num(r.paid_amount)), late: daysBetween(r.due_date, today) })).filter(r => r.left > 0.009)
  const overdue = rows.filter(r => r.late > 0)
  const ids = overdue.map(r => r.id)
  const demanded = new Set<string>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data: e } = await db.from('invoice_emails').select('invoice_id').in('invoice_id', ids.slice(i, i + 200)).eq('kind', 'demand').eq('status', 'sent')
    for (const x of e ?? []) demanded.add(String(x.invoice_id))
  }
  const sums = new Map<string, number>()
  for (const r of overdue) sums.set(r.currency || '', r2((sums.get(r.currency || '') ?? 0) + r.left))
  const byBuyer = new Map<string, { name: string; left: number; cur: string; n: number; oldest: number; email: boolean; paused: boolean }>()
  for (const r of overdue) {
    const k = `${(r.buyer_name ?? '?').toLowerCase()}|${r.currency ?? ''}`
    const b = byBuyer.get(k) ?? { name: r.buyer_name ?? '?', left: 0, cur: r.currency ?? '', n: 0, oldest: 0, email: false, paused: false }
    b.left = r2(b.left + r.left)
    b.n++
    b.oldest = Math.max(b.oldest, r.late)
    b.email ||= !!r.buyer_email
    b.paused ||= !!r.reminders_disabled
    byBuyer.set(k, b)
  }
  // przypomnienia, które plan wyśle w najbliższych 7 dniach
  let upcoming = 0
  if (plan.enabled) {
    for (const r of rows) {
      if (!r.buyer_email || r.reminders_disabled) continue
      for (let d = 0; d < 7; d++) {
        const late = r.late + d
        if ((plan.before > 0 && late === -plan.before) || (late > 0 && plan.after.includes(late))) upcoming++
      }
    }
  }
  const demand = overdue.filter(r => r.late >= DEMAND_AFTER_DAYS && num(r.reminders_sent) >= 1 && !demanded.has(r.id) && r.buyer_email && !r.reminders_disabled)
  const noEmail = overdue.filter(r => !r.buyer_email)
  const lines = [
    `Plan przypomnień (Ustawienia faktur): ${plan.enabled ? `WŁĄCZONY – ${plan.before ? `${plan.before} dni przed terminem, ` : ''}po terminie w dniach ${plan.after.join(', ') || '—'}` : 'WYŁĄCZONY – przypomnienia nie wychodzą same'}${emailConfigured() ? '' : ' (UWAGA: wysyłka e-maili nie jest skonfigurowana)'}.`,
    overdue.length
      ? `Należności po terminie: ${overdue.length} faktur, razem ${[...sums].map(([c, v]) => `${v.toFixed(2)} ${c}`).join(' + ')}.`
      : 'Brak należności po terminie.',
    ...[...byBuyer.values()]
      .sort((a, b) => b.left - a.left)
      .slice(0, 6)
      .map(b => `- ${b.name}: ${b.left.toFixed(2)} ${b.cur}, ${b.n} fakt., najstarsza ${b.oldest} dni po terminie${b.email ? '' : ', BRAK e-maila'}${b.paused ? ', przypomnienia wstrzymane' : ''}`),
    plan.enabled ? `W najbliższych 7 dniach plan wyśle ok. ${upcoming} przypomnień.` : '',
    demand.length
      ? `Kandydaci do wezwania do zapłaty (≥ ${DEMAND_AFTER_DAYS} dni po terminie, po przypomnieniu, bez wezwania): ${demand
          .slice(0, 5)
          .map(r => `${r.number} (${r.buyer_name}, ${r.left.toFixed(2)} ${r.currency ?? ''}, ${r.late} dni, id ${r.id}, e-mail ${r.buyer_email})`)
          .join('; ')}. Wezwanie wyślesz narzędziem wyslij_fakture_mailem z rodzajem „demand” – osoba potwierdza każde.`
      : '',
    noEmail.length ? `Bez e-maila nabywcy (nie dostaną przypomnień): ${noEmail.slice(0, 5).map(r => r.number).join(', ')}${noEmail.length > 5 ? ` i ${noEmail.length - 5} innych` : ''}.` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

export async function pauseDunning(db: SupabaseClient, companyId: string, q: string): Promise<{ ids: string[]; numbers: string[] }> {
  const t = q.trim().slice(0, 100)
  if (t.length < 2) return { ids: [], numbers: [] }
  const esc = t.replace(/[%_,()]/g, ' ')
  const { data, error } = await db
    .from('sales_invoices')
    .select('id, number')
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .neq('payment_status', 'paid')
    .eq('reminders_disabled', false)
    .or(`number.eq.${esc},buyer_name.ilike.%${esc}%`)
    .limit(100)
  if (error) throw new Error(error.message)
  const ids = (data ?? []).map(r => String(r.id))
  if (ids.length) {
    const u = await db.from('sales_invoices').update({ reminders_disabled: true }).in('id', ids).eq('company_id', companyId)
    if (u.error) throw new Error(u.error.message)
  }
  return { ids, numbers: (data ?? []).map(r => String(r.number ?? '')) }
}

export async function resumeDunning(db: SupabaseClient, companyId: string, ids: string[]): Promise<void> {
  const ok = ids.filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100)
  if (!ok.length) return
  const { error } = await db.from('sales_invoices').update({ reminders_disabled: false }).in('id', ok).eq('company_id', companyId)
  if (error) throw new Error(error.message)
}

export function dunningTool(o: { supabase: SupabaseClient; companyId: string; canEdit: boolean; actions: MiskaAssistantAction[] }) {
  return tool({
    description:
      'Windykacja należności tej firmy. akcja „stan”: kto zalega i ile, ile przypomnień poszło, komu brak e-maila, kandydaci do wezwania do zapłaty, czy plan automatycznych przypomnień jest włączony. ' +
      '„ustaw_plan”: proponuje plan automatycznych przypomnień (wlaczone, dni_przed terminem 0–60, dni_po terminie np. [1, 7, 14]) – osoba zatwierdza go RAZ na karcie („Zapisz”), potem przypomnienia wychodzą same z szablonu firmy; domyślna propozycja: 3 dni przed, po terminie 1, 7, 14. ' +
      '„wstrzymaj”: „nie ponaglaj X” – wstrzymuje przypomnienia dla niezapłaconych faktur tego nabywcy albo numeru (w czacie „Cofnij”). Wezwania do zapłaty wysyłaj narzędziem wyslij_fakture_mailem (rodzaj demand), każde po potwierdzeniu.',
    inputSchema: z.object({
      akcja: z.enum(['stan', 'ustaw_plan', 'wstrzymaj']),
      wlaczone: z.boolean().optional().nullable(),
      dni_przed: z.number().int().min(0).max(60).optional().nullable(),
      dni_po: z.array(z.number().int().min(1).max(365)).max(10).optional().nullable(),
      kto: z.string().max(100).optional().nullable().describe('nabywca albo numer faktury (dla „wstrzymaj”)'),
    }),
    execute: async ({ akcja, wlaczone, dni_przed, dni_po, kto }) => {
      if (akcja === 'stan') return dunningStatusText(o.supabase, o.companyId)
      if (!o.canEdit) return { ok: false, blad: 'Ta osoba nie ma uprawnienia do faktur – zmianę musi zrobić właściciel albo osoba z uprawnieniem „Faktury”.' }
      if (akcja === 'wstrzymaj') {
        if (!kto) return { ok: false, blad: 'Dopytaj, którego nabywcy albo której faktury dotyczy.' }
        const r = await pauseDunning(o.supabase, o.companyId, kto)
        if (!r.ids.length) return { ok: false, blad: 'Nie ma niezapłaconych faktur tego nabywcy z włączonymi przypomnieniami.' }
        o.actions.push({ type: 'undoable', op: 'dunning-pause', arg: r.ids.join(','), companyId: o.companyId, label: AT.dunningPaused(r.ids.length) })
        return { ok: true, wstrzymane: r.numbers, uwaga: 'W czacie jest „Cofnij”.' }
      }
      const prev = await dunningPlan(o.supabase, o.companyId)
      const next = cleanPlan({ enabled: wlaczone ?? true, before: dni_przed ?? prev.before, after: dni_po ?? prev.after })
      o.actions.push({ type: 'confirm', op: 'dunning-plan', companyId: o.companyId, plan: next, prev, invoiceId: '', number: '', href: '/settings/email' })
      return { ok: true, uwaga: 'Pod odpowiedzią jest karta z planem – zapisze się dopiero po „Zapisz” albo „tak”. Powiedz krótko, co plan robi.' }
    },
  })
}
